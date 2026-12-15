import 'reflect-metadata';

import {describe, expect, it, jest} from '@jest/globals';

import {Trace} from './Trace.js';
import {TraceContext} from './TraceContext.js';

class TestTraceContext extends TraceContext {}

describe('Trace', () => {
  it('should return undefined when no trace context set', () => {
    expect(Trace.current()).toBeUndefined();
  });

  it('should set context inside run()', () => {
    const ctx = new TestTraceContext();
    Trace.run(ctx, () => {
      expect(Trace.current()).toBe(ctx);
    });
  });

  it('should restore undefined after run()', () => {
    const ctx = new TestTraceContext();
    Trace.run(ctx, () => {
      expect(Trace.current()).toBe(ctx);
    });
    expect(Trace.current()).toBeUndefined();
  });

  it('should support nested traces without losing outer', () => {
    const outer = new TestTraceContext();
    const inner = new TestTraceContext();
    Trace.run(outer, () => {
      expect(Trace.current()).toBe(outer);
      Trace.run(inner, () => {
        expect(Trace.current()).toBe(inner);
      });
      expect(Trace.current()).toBe(outer);
    });
    expect(Trace.current()).toBeUndefined();
  });

  it('should support deeply nested traces', () => {
    const ctx1 = new TestTraceContext();
    const ctx2 = new TestTraceContext();
    const ctx3 = new TestTraceContext();
    Trace.run(ctx1, () => {
      Trace.run(ctx2, () => {
        Trace.run(ctx3, () => {
          expect(Trace.current()).toBe(ctx3);
        });
        expect(Trace.current()).toBe(ctx2);
      });
      expect(Trace.current()).toBe(ctx1);
    });
  });

  describe('resume()', () => {
    it('should return to an existing context without touching its lifecycle', async () => {
      const startHandler = jest.fn();
      const endHandler = jest.fn();
      TraceContext.startChannel.subscribe(startHandler);
      TraceContext.endChannel.subscribe(endHandler);
      const ctx = new TestTraceContext();
      await Trace.run(ctx, async () => {});

      Trace.resume(ctx, () => {
        expect(Trace.current()).toBe(ctx);
      });

      TraceContext.startChannel.unsubscribe(startHandler);
      TraceContext.endChannel.unsubscribe(endHandler);
      expect(Trace.current()).toBeUndefined();
      expect(startHandler).toHaveBeenCalledTimes(1);
      expect(endHandler).toHaveBeenCalledTimes(1);
    });

    it('should let spans started inside attach to the resumed context', async () => {
      const ctx = new TestTraceContext();
      await Trace.run(ctx, async () => {});

      await Trace.resume(ctx, async () => {
        const child = new TestTraceContext();
        expect(child.traceId).toBe(ctx.traceId);
        expect(child.parentSpanId).toBe(ctx.spanId);
      });
    });

    it('should keep the resumed context across an async boundary', async () => {
      const ctx = new TestTraceContext();
      await Trace.run(ctx, async () => {});

      await Trace.resume(ctx, async () => {
        await new Promise(r => setTimeout(r, 5));
        expect(Trace.current()).toBe(ctx);
      });
    });

    it('should stay outside any trace when resumed without a context', async () => {
      const outer = new TestTraceContext();

      await Trace.run(outer, async () => {
        await Trace.resume(undefined, async () => {
          expect(Trace.current()).toBeUndefined();
        });
        expect(Trace.current()).toBe(outer);
      });
    });
  });
});
