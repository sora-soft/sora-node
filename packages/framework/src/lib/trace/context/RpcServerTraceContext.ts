import {invalidSpanId, invalidTraceId, TraceContext} from '../TraceContext.js';

interface IParsedTraceParent {
  traceId: string;
  parentSpanId: string;
  flags: number;
}

function parseIds(match: RegExpExecArray): IParsedTraceParent | undefined {
  const [, traceId, parentSpanId, traceFlags] = match;
  if (!traceId || !parentSpanId || !traceFlags)
    return undefined;
  if (traceId === invalidTraceId || parentSpanId === invalidSpanId)
    return undefined;
  // W3C：只解释 sampled 位，其余 trace-flags 位忽略且出站时置 0
  return {traceId, parentSpanId, flags: parseInt(traceFlags, 16) & 1};
}

// 解析 W3C Trace Context 的 traceparent 头：
// - version 00：必须严格匹配 55 字符格式
// - 高版本（除 ff）：按 00 的前三个字段解析并忽略未知扩展字段
function parseTraceParent(traceParent?: string): IParsedTraceParent | undefined {
  if (typeof traceParent !== 'string' || traceParent.length < 55)
    return undefined;

  const version = traceParent.substring(0, 2);
  if (!/^[0-9a-f]{2}$/.test(version) || version === 'ff')
    return undefined;

  if (version === '00') {
    const v00Match = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/.exec(traceParent);
    return v00Match ? parseIds(v00Match) : undefined;
  }

  // 未知字段不解析、不假设格式，只解析前 55 字符的三个核心字段
  const higherVersionMatch = /^[0-9a-f]{2}-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/.exec(traceParent.substring(0, 55));
  return higherVersionMatch ? parseIds(higherVersionMatch) : undefined;
}

export class RpcServerTraceContext extends TraceContext {
  static create(traceParent?: string, traceState?: string, name?: string) {
    const parsed = parseTraceParent(traceParent);
    if (!parsed) {
      // 缺失/非法 traceparent：必须创建新的 root trace，且不能继承当前环境 trace 或 tracestate
      return new RpcServerTraceContext(undefined, undefined, undefined, undefined, {name, root: true});
    }

    return new RpcServerTraceContext(parsed.traceId, parsed.parentSpanId, parsed.flags, traceState, {name});
  }
}
