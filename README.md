# demo-dsh-plugin

一个可运行的 **DeepSeek Harness (DSH) 插件示例**：带可配置参数，参数持久化在 profile 配置里，新会话可读，并提供一个真正的图形设置页。

同时包含把这次开发过程沉淀下来的 **skill**，下次做同类插件可以直接复用。

## 目录

```
demo-dsh-plugin/
├── plugin/                                  # 插件包本体
│   ├── package.json                         # 包清单：dsh.bundle + dsh.client
│   ├── cordis.patch.yml                     # 注册插件行 + 初始参数
│   ├── index.js                             # Host 半（读取参数、注入提示词、读写 HTTP 接口）
│   ├── client.js                            # Client 半（设置页 UI）
│   ├── locale/{en,zh}.json                  # 插件标题与描述
│   ├── icon.svg
│   └── README.md
└── skills/dsh-configurable-plugin/
    └── SKILL.md                             # 《开发带配置界面的 DSH 插件》技能文档
```

## 这个插件做了什么

四个参数：`greeting`（问候语）、`favoriteColor`（喜欢的颜色）、`note`（备注）、`enabled`（是否启用）。

- **Host 半**读取 profile 里的插件配置，把它们注册成提示词片段，所以同一 profile 下的**新会话**都能读到。
- 配置保存在 profile 的 `cordis.patch.yml` 里，是 **profile 级共享配置**，不是每个会话各存一份。
- **Client 半**在「设置」里注册一个独立页面，可直接编辑并保存；保存通过 `configEditor` 写回 profile，不手改 YAML。

## 安装

在 DSH 里安装本地插件目录：

```
plugin_manager install_bundle  target=<本仓库 plugin 目录的绝对路径>
```

或用界面：**Settings → Plugins → Add plugin**，选择 `plugin/` 目录。

安装后：

1. **Settings** 里会多一个「跨会话参数 / Session parameters」页面；
2. 新建一个会话，模型上下文里会出现这些参数。

> 替换已安装版本时必须先 `remove_bundle` 再 `install_bundle`，否则不会加载新代码（会返回 `already-installed`）。

## 关键坑（详见 skill）

| 写法 | 结果 |
| --- | --- |
| `export const Config = { foo: String }` | 崩溃：`Cannot read properties of undefined (reading 'validate')` |
| 用了 `ctx.systemPrompt` 却没写 `inject` | 崩溃：`cannot get property "systemPrompt" without inject` |
| 不声明 `Config`，直接用 `apply(ctx, config)` | ✅ 推荐 |

另一个常见误判：**DSH 目前不会自动生成配置表单**，想要 UI 入口就必须自己写 Client 半。

## 使用 skill

把 `skills/dsh-configurable-plugin/` 复制到 `~/.dsh/skills/` 下即可：

```sh
cp -R skills/dsh-configurable-plugin ~/.dsh/skills/
```

之后在新会话里说「开发一个可以配置参数的插件」就会命中它。

## 说明

示例参数值（问候语「你好」、喜欢的颜色「蓝色」）只是占位演示，可以随意改。
