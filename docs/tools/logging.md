# 日志

sora 框架的日志系统采用 **Logger 与 Output 分离**的设计。Logger 负责产生结构化的日志数据，Output 负责将这些数据输出到具体的目的地。一个 Logger 可以没有 Output（静默），也可以挂载多个 Output（同时输出到控制台和文件）。

## 架构

```
Logger (产生日志数据)
  │
  │  ILoggerData (固定结构)
  │  ┌──────────────────────────────────┐
  │  │ time, timeString, identify,     │
  │  │ category, level, error,         │
  │  │ content, position, stack,       │
  │  │ raw, pid, trace                 │
  │  └──────────────────────────────────┘
  │
  ├── pipe(ConsoleOutput)  ──▶ console.log (彩色)
  ├── pipe(FileOutput)     ──▶ 文件 (按日期轮转)
  └── pipe(YourOutput)     ──▶ 数据库、消息队列...
```

Logger 产出的数据格式（`ILoggerData`）是固定的，Output 可以自由决定如何组织和展示这些内容。

## Logger

框架内置三个 Logger 实例：

| Logger | identify | 用途 |
|--------|----------|------|
| `Runtime.frameLogger` | `framework` | 框架内部日志（启动、关闭、状态变更等） |
| `Runtime.rpcLogger` | `rpc` | RPC 通信日志（请求、响应、连接等） |
| `AppLogger` | `app` | 应用业务日志（模板项目中自定义） |

### 日志方法

```typescript
Runtime.frameLogger.info('runtime', { event: 'load-config', config: options });
Runtime.frameLogger.success('framework', { event: 'start-runtime-success' });
Runtime.frameLogger.warn('connector', { event: 'connector-response-not-enabled' });
Runtime.frameLogger.error('listener', err, { event: 'listener-connector-off-error' });
Runtime.frameLogger.debug('runtime', { event: 'service-state-change', state });
Runtime.frameLogger.fatal('runtime', err, { event: 'connect-discovery' });
```

| 方法 | 说明 |
|------|------|
| `debug(category, content)` | 调试信息，需开启 debug 模式 |
| `info(category, content)` | 一般信息 |
| `success(category, content)` | 成功信息 |
| `warn(category, content)` | 警告 |
| `error(category, error, content)` | 错误，自动根据 `ExError.level` 路由到合适的日志级别 |
| `fatal(category, error, content)` | 致命错误 |

### category 自动推断

通过 `logger.category` 访问的 `CategoryLogger` 会自动从当前的 Context 中推断 category，无需手动传递：

```typescript
// 在 Worker/Service 内部使用
this.logger_.category.info({ event: 'sync-completed', count: 100 });
// category 自动推断为当前作用域的名称
```

## 与追踪关联

日志是在追踪链路里写入的，`ILoggerData.trace` 就会带上当前 span 的追踪字段；不在追踪链路里写入的日志（启动、连接管理、定时器等）没有这个字段。

| 字段 | 说明 |
|------|------|
| `trace.traceId` | 32 位十六进制。一条调用链跨多个服务都是同一个值，用它找全一次请求的全部日志 |
| `trace.spanId` | 16 位十六进制。写入这条日志时所在的 span，用来区分链路里的各个段落 |
| `trace.parentSpanId` | 16 位十六进制，上游 span id；root span 没有该字段 |
| `trace.traceFlags` | W3C trace-flags 整数，当前仅最低位 sampled 有效（0/1） |
| `trace.spanName` | 当前 span 名称（如 `HTTP POST /user/login`、`RPC Server user/login`） |
| `trace.spanDurationMs` | 写日志时 span 已持续的毫秒数；span 已结束时为总耗时 |

RPC 请求的处理过程（中间件、handler 以及它们 `await` 到的代码）都在服务端 span 里，这些日志天然带上 trace。定时任务 `doJobInterval` 的每次执行和命令 `Runtime.runCommand` 会各自开启一条 trace，入口自己的日志因此也能关联。

`trace` 是在**写入日志的那一刻**取的，和 Output 何时输出无关，所以排队的日志也不会串到别的请求上。模板的 FileOutput 会把它作为一个字段输出，`ConsoleOutput` 不打印。

需要跨过异步链断裂的地方（第三方库的回调、共享事件源的回调）时，用 `Context.wrap` 把作用域和 trace 一并带过去，见[上下文与作用域](/tools/context-scope#context-wrap)。

## Output

Output 通过 `pipe()` 挂载到 Logger，支持链式调用：

```typescript
Runtime.frameLogger.pipe(consoleOutput).pipe(fileOutput);
Runtime.rpcLogger.pipe(consoleOutput).pipe(fileOutput);
appLogger.pipe(consoleOutput).pipe(fileOutput);
```

每个 Output 可以通过 `levels` 选项过滤只接收特定级别的日志：

```typescript
const consoleOutput = new ConsoleOutput({
  levels: [LogLevel.Info, LogLevel.Success, LogLevel.Warn, LogLevel.Error, LogLevel.Fatal],
});
```

### ConsoleOutput

框架内置，输出到控制台并使用 chalk 着色：

```typescript
import { ConsoleOutput } from '@sora-soft/framework';

const consoleOutput = new ConsoleOutput({
  levels: [LogLevel.Info, LogLevel.Success, LogLevel.Warn, LogLevel.Error, LogLevel.Fatal],
});
```

输出格式：

```
2024-01-15T10:30:00+08:00,2,framework,runtime,Runtime.ts:38,{"event":"load-config"}
```

`ConsoleOutput` 不打印 trace，即使日志带有 trace 也保持上面的格式。

### FileOutput

模板项目内置，按日期自动轮转日志文件，以 JSON Lines 输出，一行一条：

```typescript
import { FileOutput } from './lib/FileLogger.js';

// 路径里的字面量部分用方括号括起来，其余部分按 moment 的格式解析
const fileOutput = new FileOutput({
  levels: logLevels,
  fileFormat: '[logs/app-]YYYY-MM-DD[.log]',
});
```

每行是一个 JSON 对象：

```json
{"time":"2026-01-15T02:30:00.000Z","level":2,"identify":"rpc","category":"service.account","position":"Route.ts:137","pid":12345,"trace":{"traceId":"4bf92f3577b34da6a3ce929d0e0e4736","spanId":"00f067aa0ba902b7","parentSpanId":"b7ad6b7169203331","traceFlags":1,"spanName":"RPC Server user/login","spanDurationMs":12},"content":{"event":"receive-rpc-request","method":"login"}}
```

| 字段 | 说明 |
|------|------|
| `time` | ISO 8601 时间 |
| `level` | 日志级别，与 `LogLevel` 的枚举值一致 |
| `identify` / `category` / `position` | 来源信息，与 `ConsoleOutput` 输出的对应列一致 |
| `pid` | 进程 ID |
| `trace` | 当前 span 的追踪信息（`traceId`、`spanId`、`parentSpanId`、`traceFlags`、`spanName`、`spanDurationMs`），不在追踪链路里时没有这个字段 |
| `error` | 错误的 `code`、`name`、`message`、`stack`、`args`，没有错误时没有这个字段 |
| `content` | 结构化的日志内容，即传给 Logger 的原始内容 |

### 自定义 Output

继承 `LoggerOutput` 实现 `output()` 和 `end()` 方法即可：

```typescript
import { LoggerOutput, type ILoggerData } from '@sora-soft/framework';

class DatabaseOutput extends LoggerOutput {
  protected async output(log: ILoggerData): Promise<void> {
    await db.insert('logs', {
      time: log.time,
      level: log.level,
      identify: log.identify,
      category: log.category,
      content: log.content,
      traceId: log.trace?.traceId,
    });
  }

  async end(): Promise<void> {
    // 关闭数据库连接等清理操作
  }
}
```

> **提示：** 每个 Output 内部使用队列执行器（QueueExecutor）序列化写入，确保即使在高并发场景下日志也不会交错。
