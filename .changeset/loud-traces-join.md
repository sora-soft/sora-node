---
"@sora-soft/framework": minor
"@sora-soft/base-cluster-template": patch
"@sora-soft/account-cluster-template": patch
"@sora-soft/http-server-template": patch
---

日志关联分布式追踪：在追踪链路里写入的日志带上 traceId 和 spanId（`ILoggerData.trace`）；模板的 FileOutput 改为 JSON Lines 输出，一行一条，trace 是其中一个字段，ConsoleOutput 保持原格式；RPC 回包的响应头带回服务端 span 的 traceparent；定时任务 `doJobInterval` 的每次执行与新增的 `Runtime.runCommand` 各自开启一条 trace。

修复：`Trace.run` 在 span 结束之后才返回，同一个 TraceContext 只能运行一次，不再产生无人接住的 ErrDuplicateTraceEnd；`Context.wrap` 改为在 wrap 时快照作用域和追踪上下文（与文档一致），并新增 `Trace.resume` 用于回到已有的追踪上下文；`QueueExecutor` 排队的任务在提交者的上下文中执行，不再落到第一个提交者的上下文里
