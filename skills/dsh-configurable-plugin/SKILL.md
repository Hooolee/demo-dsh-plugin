---
name: dsh-configurable-plugin
description: 开发一个「带可配置参数 + 可视化设置页」的 DeepSeek Harness (DSH) 插件。当用户要做一个 DSH 插件、需要几个可调参数、需要参数持久化并在新会话可读、或需要给插件加一个 UI 配置入口时使用。也适用于给已有 DSH 插件补设置页、或排查插件激活失败（validate undefined / without inject）这类问题。Trigger 包括「开发 DSH 插件」「插件加配置」「插件设置页」「参数持久化」。
---

# 开发带配置界面的 DSH 插件

本 skill 记录了一套**已在 DSH Desktop 实测跑通**的做法：Host 半读取参数并注入模型上下文，Client 半提供一个真正的设置页，保存时通过 `configEditor` 写回 profile 配置。

## 先确认这三件事

1. **参数的作用域**。DSH 的插件 `config` 是 **profile 级**的：写在 profile 的 `cordis.patch.yml` 里，同一 profile 下所有会话共享。它**不是**「每个会话各自存一份值」。如果用户要的是会话独立状态，那要用 session projection，不是插件 config。
2. **参数要能被模型看到**，就用 `ctx.systemPrompt.section()`；只想要 UI 和存储，就不必注入提示词。
3. **DSH 没有「自动生成的配置表单」**。`@deepseek-ai/dsh-settings` 只暴露 `.volatile()` 字段，而且官方 README 明确写着「no shipped client does so yet」。所以「要一个 UI 入口」= **必须自己写 Client 半**。这是最容易误判的一点。

## 目录结构

```
my-plugin/
├── package.json          # 包清单 + dsh.bundle + dsh.client
├── cordis.patch.yml      # 注册插件行 + 初始 config
├── index.js              # Host 半（Node）
├── client.js             # Client 半（浏览器）
├── locale/en.json        # 插件标题/描述（Plugins 列表用）
├── locale/zh.json
├── icon.svg
└── README.md
```

## 1. package.json

Host + Client 双半，关键在 `dsh.client`：

```json
{
  "name": "@local/my-plugin",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./index.js",
    "./client": "./client.js",
    "./locale/*.json": "./locale/*.json",
    "./icon": "./icon.svg"
  },
  "files": ["index.js", "client.js", "cordis.patch.yml", "locale/*.json", "icon.svg", "README.md"],
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "platform": "web",
      "immediately": true,
      "inject": ["@deepseek-ai/dsh-client-ui-settings-general"]
    }
  }
}
```

- `dsh.client.inject` 只需写**真实存在的包名**，它只是排序/展示用的信息，不参与运行时依赖。
- 纯 Host 插件（不要 UI）可以整个删掉 `./client` 导出和 `dsh.client` 段。

## 2. cordis.patch.yml

```yaml
- insert:
    - id: plugin-my-plugin
      name: '@local/my-plugin'
      config:
        greeting: 你好
        enabled: true
```

`id` 是 Loader 行 id（后面 `configEditor` 靠它定位），`config` 就是插件读到的初始参数。

## 3. Host 半：index.js

### 致命坑位

| 写法 | 结果 |
|---|---|
| `export const Config = { greeting: String }` | **崩溃**：`TypeError: Cannot read properties of undefined (reading 'validate')` |
| 用了 `ctx.systemPrompt` 却漏声明 inject | **崩溃**：`Error: cannot get property "systemPrompt" without inject` |
| 完全不写 `Config` | ✅ 最省事，参数用 `apply(ctx, config)` 的第二个参数即可 |

如果确实要做 schema 校验，必须用 schemastery（`z.object({...})`），**不能**用原生 JS 对象字面量。多数场景直接用 `apply(ctx, config)` + 自己校验更简单。

### 骨架

```js
import { randomUUID, timingSafeEqual } from 'node:crypto';

// 用到的每个服务都必须声明，否则激活失败
export const inject = ['webServer', 'systemPrompt'];

const ROUTE_PREFIX = '/plugin/my-plugin';
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function apply(ctx, config) {
  // 每次插件激活都会拿到当前 profile 配置
  const values = { greeting: String(config?.greeting ?? '你好'), enabled: config?.enabled !== false };
  const token = randomUUID();          // 写接口的 CSRF 令牌
  const editor = ctx.get('configEditor');

  // 让模型看到参数（可选）
  if (values.enabled) {
    ctx.systemPrompt.section({
      name: 'my-plugin-values',
      order: 100,
      text: () => `【参数】问候语：${values.greeting}`,
    });
  }

  // 读接口
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/state`,
    handler: async (req, res) => json(res, 200, { ok: true, state: { ...values, token, editable: editor !== undefined } }),
  }), 'my-plugin: read state');

  // 写接口 —— 通过 configEditor 落盘，绝不自己改 cordis.patch.yml
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: `${ROUTE_PREFIX}/save`,
    handler: async (req, res) => {
      if (!LOOPBACK.has(req.socket?.remoteAddress)) return json(res, 403, { ok: false, error: '只允许本机访问' });
      if (!sameToken(req.headers['x-my-plugin-token'], token)) return json(res, 403, { ok: false, error: '请刷新后重试' });
      const body = await readBody(req);
      const entry = ctx.fiber.entry;
      if (editor === undefined || entry === undefined) return json(res, 409, { ok: false, error: '当前 profile 不支持保存' });
      await editor.edit(entry, current => ({ ...current, ...body }));
      return json(res, 200, { ok: true });
    },
  }), 'my-plugin: save');
}
```

要点：

- **所有注册都包在 `ctx.effect(() => ..., 'label')` 里**，插件卸载时才会自动清理。
- `ctx.get('configEditor')` 用 `ctx.get`（可能是 undefined），不要用 `ctx.configEditor`。
- `ctx.fiber.entry` 是当前 Loader 行，`editor.edit(entry, fn)` 会校验、串行化写入、拒绝被更高层覆盖的值。
- 普通字段写入会**重启该插件**（`apply` 重新执行重建状态），这是预期行为。
- 请求体要限长、校验类型和长度，别直接信任浏览器。

## 4. Client 半：client.js

浏览器半用 `window.__ModuleLoader__.load` 包裹，React 从 `require('react')` 拿：

```js
window.__ModuleLoader__.load({
  id: '@local/my-plugin',            // 必须等于包名
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register('my-plugin', { en: {...}, zh: {...} }), 'my-plugin: dictionaries');
        const t = ctx.locale.bind('my-plugin');

        function Panel() {
          // fetch('/plugin/my-plugin/state') 读取
          // fetch('/plugin/my-plugin/save', { method:'POST', headers:{'x-my-plugin-token': state.token} }) 保存
          return h('section', { className: 'mp-params' }, /* ...表单... */);
        }

        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'my-plugin', order: 16, label: () => t('title'),
        }, Panel));
      },
    };
  },
});
```

### 把设置页挂到哪：三个位置

用 `cordis_inspect_query`（platform=client, provider=Slots, method=listSubTree）确认可用 slot 和 occupant：

| Slot | 效果 | 注册参数 |
|---|---|---|
| `settings.section` | 「设置」里多一个**独立页面**（推荐） | `{ name, id, order, label }`，组件收到 `{ close }` |
| `plugins.row.config` | 插件行详情页里的配置 | key = `<包名>#<rowId>` |
| `plugins.bundle.config` | 整个 bundle 页里的配置 | key = 包名 |

三点注意：

- **禁止** `require('@deepseek-ai/dsh-client-ui-primitives')` 或任何其它 Harness Client 包。要用控件就自己写 markup。
- 样式只用主题 token（`--dsw-alias-label-primary`、`--dsw-alias-bg-layer-1`、`--dsw-alias-border-l1`、`--dsw-alias-brand-primary`、`--dsw-alias-state-error-primary`），不要写死颜色。
- 可见文案走 `ctx.locale.register` + `t()`，别硬编码在组件里（至少中英各一份）。

## 5. 安装与验证

```text
plugin_manager action=install_bundle target=<插件目录绝对路径>
```

**替换已安装的插件必须先删再装**，否则返回 `already-installed` 且不会加载新代码：

```text
plugin_manager action=remove_bundle target=@local/my-plugin
plugin_manager action=install_bundle target=<绝对路径>
```

看返回的 `application` 字段（`applied` 才是真的生效），`failed` 时读 `error.diagnostic`。

验证清单：

1. `plugin_manager action=list_plugins` → 该行 `fiberPhase: "active"`。
2. `cordis_inspect_query`（platform=host, provider=Config, method=listConfigs, input={`entry`:`include:<行id>`}）→ `status` 为 `absent`（未声明 Config，正常）或 `schema`；`unsupported` 表示 Config 写法有问题。
3. `cordis_inspect_query`（platform=client, provider=Slots, method=listSubTree, input={`root`:`settings.section`}）→ 自己的 id 出现在 `selected.occupants` 里，`active: true`。
4. 让用户在页面上打开「设置」实际点一遍；**不要只凭 slot 注册就宣布 UI 成功**。

### 关于直接 curl 验证

`http://127.0.0.1:<port>/` 和插件路由都要求认证，未带凭据一律返回 `401 unauthorized`。别把它当成路由写错了。要么在已认证的浏览器上下文里 fetch，要么直接让用户点页面。

## 常见故障对照

| 现象 | 原因 | 处理 |
|---|---|---|
| `Cannot read properties of undefined (reading 'validate')` | `Config` 用了原生对象 | 删掉 `Config`，或改用 schemastery `z.object` |
| `cannot get property "X" without inject` | 漏声明服务 | `export const inject = [...X]` |
| Settings 里看不到入口 | 只加了 Host，没写 Client 半 | 补 `client.js` + `dsh.client` |
| 改了代码但没生效 | 包已安装 | `remove_bundle` 后再 `install_bundle` |
| 保存报「被更高层覆盖」 | home patch / 命令行 overlay 优先 | 改那些层，或让用户改 |
| slot 注册了但页面空白 | 组件抛错 | 看浏览器 console 的 `slot entry crashed in '<slot>'` |

## 参考文档

需要更权威的细节时读 `dsh-doc` skill 的 references：`host-plugin.md`（Host 导出形式、清单字段）、`ui-plugin.md`（Client 模块与 slot）、`configuration.md`（configEditor 保存）、`practices.md`（扩展点选择）、`verification.md`（验证与不夸大结论）。

## 一个可跑的完整样例

本仓库的 `plugin/` 目录就是实测通过的完整实现，可直接对照抄：

```
plugin/
├── package.json      # dsh.bundle + dsh.client
├── cordis.patch.yml  # 注册行 + 初始 config
├── index.js          # Host 半
├── client.js         # Client 半
├── locale/{en,zh}.json
└── icon.svg
```

它演示了：4 个参数（3 个字符串 + 1 个布尔）、Host 注入 systemPrompt、webServer 读写路由 + CSRF 令牌、`settings.section` 设置页、通过 configEditor 持久化。特别注意它的 `index.js` **没有导出 `Config`** —— 这是当初踩坑后的结论。
