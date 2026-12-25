# @sora-soft/http-support

## 2.4.0

### Minor Changes

- 86a30bf: - W3C Trace Context 协议修正：无/非法 `traceparent` 强制创建 root（不再继承 ambient trace）、支持高版本 traceparent 前缀解析、trace-flags 未知位清零、tracestate 增加字符集/重复 key/512 字符截断校验，空 tracestate 不再发送。
  - 日志 `trace` 字段新增 `parentSpanId`、`traceFlags`、`spanName`、`spanDurationMs`；为 HTTP、RPC 服务端/客户端、命令与定时任务 span 设置名称。
  - HTTPListener 在 Koa 中间件之前建立请求级 trace 上下文，CORS 拒绝、健康检查、OPTIONS、body 解析失败等早退路径同样带 traceId 日志与响应 `traceparent`；PacketHandler 复用连接上的入口 trace，避免同一 HTTP 请求重复生成服务端 span。

### Patch Changes

- Updated dependencies [86a30bf]
  - @sora-soft/framework@2.4.0

## 2.3.1

### Patch Changes

- Updated dependencies [0c933e0]
  - @sora-soft/framework@2.3.0

## 2.3.0

### Minor Changes

- 82b9396: WebSocketListener 构造函数新增 koa 参数用于在同端口处理普通 http 请求（如健康检查），并暴露 httpServer getter；修复 shutdown 时未显式关闭 httpServer 导致端口泄漏的问题。模板中 ws listener 与 http listener 共享同一个 koa 实例

## 2.2.3

### Patch Changes

- 3ba31ed: 修复 HTTPConnector 硬编码 RpcId 造成请求端超时的问题

## 2.2.2

### Patch Changes

- Updated dependencies
  - @sora-soft/framework@2.2.2

## 2.2.1

### Patch Changes

- Updated dependencies
  - @sora-soft/framework@2.2.1

## 2.2.0

### Minor Changes

- 3eb0584: 放弃 vite 编译链，使用 ts-patch + jest 测试平台
- 7bed083: 重新使用 ts-patch 作为编译器

### Patch Changes

- Updated dependencies [ae9abda]
- Updated dependencies [3eb0584]
- Updated dependencies [7bed083]
  - @sora-soft/framework@2.2.0
  - @sora-soft/typia-decorator@2.2.0

## 2.1.0

### Minor Changes

- a442c83: 修复 vite 编译报错的问题

### Patch Changes

- Updated dependencies [a442c83]
  - @sora-soft/typia-decorator@2.1.0
  - @sora-soft/framework@2.1.0

## 2.0.5

### Patch Changes

- Updated dependencies
  - @sora-soft/framework@2.0.4

## 2.0.4

### Patch Changes

- Updated dependencies [e658274]
- Updated dependencies [5adba31]
  - @sora-soft/framework@2.0.3

## 2.0.3

### Patch Changes

- 修复拼写错误

## 2.0.2

### Patch Changes

- 926d960: 为 component 依赖库添加文档
- ae7a0d7: 框架文档精细调整
- Updated dependencies [827dcd3]
- Updated dependencies [24c4d48]
  - @sora-soft/framework@2.0.2
  - @sora-soft/typia-decorator@2.0.2
