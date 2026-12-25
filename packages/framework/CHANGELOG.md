# @sora-soft/framework

## 2.4.0

### Minor Changes

- 86a30bf: - W3C Trace Context 协议修正：无/非法 `traceparent` 强制创建 root（不再继承 ambient trace）、支持高版本 traceparent 前缀解析、trace-flags 未知位清零、tracestate 增加字符集/重复 key/512 字符截断校验，空 tracestate 不再发送。
  - 日志 `trace` 字段新增 `parentSpanId`、`traceFlags`、`spanName`、`spanDurationMs`；为 HTTP、RPC 服务端/客户端、命令与定时任务 span 设置名称。
  - HTTPListener 在 Koa 中间件之前建立请求级 trace 上下文，CORS 拒绝、健康检查、OPTIONS、body 解析失败等早退路径同样带 traceId 日志与响应 `traceparent`；PacketHandler 复用连接上的入口 trace，避免同一 HTTP 请求重复生成服务端 span。

## 2.3.0

### Minor Changes

- 0c933e0: 日志关联分布式追踪：在追踪链路里写入的日志带上 traceId 和 spanId（`ILoggerData.trace`）；模板的 FileOutput 改为 JSON Lines 输出，一行一条，trace 是其中一个字段，ConsoleOutput 保持原格式；RPC 回包的响应头带回服务端 span 的 traceparent；定时任务 `doJobInterval` 的每次执行与新增的 `Runtime.runCommand` 各自开启一条 trace。

  修复：`Trace.run` 在 span 结束之后才返回，同一个 TraceContext 只能运行一次，不再产生无人接住的 ErrDuplicateTraceEnd；`Context.wrap` 改为在 wrap 时快照作用域和追踪上下文（与文档一致），并新增 `Trace.resume` 用于回到已有的追踪上下文；`QueueExecutor` 排队的任务在提交者的上下文中执行，不再落到第一个提交者的上下文里

## 2.2.2

### Patch Changes

- 修复 RPCResponseError 屏蔽错误详情问题

## 2.2.1

### Patch Changes

- 修复 service meta labels 字段缺省值类型错误的问题

## 2.2.0

### Minor Changes

- ae9abda: 修复 Context 树形管理混乱的问题
- 3eb0584: 放弃 vite 编译链，使用 ts-patch + jest 测试平台
- 7bed083: 重新使用 ts-patch 作为编译器

### Patch Changes

- Updated dependencies [3eb0584]
- Updated dependencies [7bed083]
  - @sora-soft/typia-decorator@2.2.0

## 2.1.0

### Minor Changes

- a442c83: 修复 vite 编译报错的问题

### Patch Changes

- Updated dependencies [a442c83]
  - @sora-soft/typia-decorator@2.1.0

## 2.0.4

### Patch Changes

- 更新版本

## 2.0.3

### Patch Changes

- e658274: fix : 修复 Context 循环依赖问题
- 5adba31: fix: 修复测试工具文件缺少的问题

## 2.0.2

### Patch Changes

- 827dcd3: 为 framework 添加文档
- Updated dependencies [24c4d48]
  - @sora-soft/typia-decorator@2.0.2
