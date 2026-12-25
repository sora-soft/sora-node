import {Trace} from '../Trace.js';
import {TraceContext} from '../TraceContext.js';

export class InnerTraceContext extends TraceContext {
  static create(name?: string, options?: {root?: boolean}) {
    const trace = Trace.current();
    if (trace && !options?.root) {
      return new InnerTraceContext(trace.traceId, trace.spanId, trace.flags, trace.traceState.serialize(), {name});
    }
    return new InnerTraceContext(undefined, undefined, undefined, undefined, {name, root: true});
  }
}
