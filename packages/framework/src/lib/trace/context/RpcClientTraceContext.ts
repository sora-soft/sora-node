import {Trace} from '../Trace.js';
import {TraceContext} from '../TraceContext.js';

export class RpcClientTraceContext extends TraceContext {
  static create(name?: string) {
    const trace = Trace.current();
    if (!trace) {
      return new RpcClientTraceContext(undefined, undefined, undefined, undefined, {name});
    }
    return new RpcClientTraceContext(trace.traceId, trace.spanId, trace.flags, trace.traceState.serialize(), {name});
  }
}
