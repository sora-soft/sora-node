---
"@sora-soft/framework": minor
"@sora-soft/http-support": minor
---

- W3C Trace Context 协议修正：无/非法 `traceparent` 强制创建 root（不再继承 ambient trace）、支持高版本 traceparent 前缀解析、trace-flags 未知位清零、tracestate 增加字符集/重复 key/512 字符截断校验，空 tracestate 不再发送。
- 日志 `trace` 字段新增 `parentSpanId`、`traceFlags`、`spanName`、`spanDurationMs`；为 HTTP、RPC 服务端/客户端、命令与定时任务 span 设置名称。
- HTTPListener 在 Koa 中间件之前建立请求级 trace 上下文，CORS 拒绝、健康检查、OPTIONS、body 解析失败等早退路径同样带 traceId 日志与响应 `traceparent`；PacketHandler 复用连接上的入口 trace，避免同一 HTTP 请求重复生成服务端 span。
