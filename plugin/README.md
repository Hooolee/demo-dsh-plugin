# DSH 跨会话参数示例插件

这是一个用于学习 DSH Host 插件结构的最小示例：manifest、bundle patch 和 `apply(ctx, config)`。配置由 bundle patch 提供，再传入 `apply`。

## 参数如何跨新会话读取

`cordis.patch.yml` 里的 `config` 是 profile 级插件配置。插件每次激活时，DSH 将其传给 `apply` 的第二个参数。这里的 `greeting`、`favoriteColor`、`enabled` 和 `note` 不保存在某个会话的内存里，因此在同一 profile 下启动并使用此插件的新会话时，仍能读到对应配置。示例将值加入 `systemPrompt`，可在会话中观察到。

这与“每个会话单独保存自己的值”不同。本示例不写入会话事件，也不提供会话专属存储。

## 文件结构

- `package.json`：包入口、导出、bundle 声明
- `cordis.patch.yml`：注册插件，并给出演示参数
- `index.js`：插件实现；配置通过插件参数传入 `apply(ctx, config)`
- `locale/`：插件标题与描述
- `icon.svg`：插件图标

## 安装

在 DSH 的 **Plugins** 页面选择 **Add plugin**，添加本目录。插件添加后会安装/启用代码，因此只应在自己控制的 profile 中使用这个教学示例。

```text
@local/dsh-session-params
```

安装时以实际目录的绝对路径为准。配置变更可在用户的 `cordis.patch.yml` 对应插件条目的 `config` 中进行，例如：

```yaml
config:
  greeting: 你好
  favoriteColor: 绿色
  enabled: true
  note: 在新的会话中仍然可以看到
```

在新会话中检查提示词/模型上下文，确认参数值已出现。若 profile 或插件配置不同，新会话读取的值也会不同。

## 核心代码

```js
export function apply(ctx, config) {
  // config.greeting 等来自 profile 插件配置
}
```
