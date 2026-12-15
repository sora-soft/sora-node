import 'reflect-metadata';

import {describe, expect, it} from '@jest/globals';

import {Context} from '../lib/context/Context.js';
import type {Scope} from '../lib/context/Scope.js';
import {InnerTraceContext} from '../lib/trace/context/InnerTraceContext.js';
import {Trace} from '../lib/trace/Trace.js';
import type {TraceContext} from '../lib/trace/TraceContext.js';
import {MockScope} from '../test/tools/mock/MockScope.js';
import {QueueExecutor} from './QueueExecutor.js';

interface IJobContext {
  chain: string[];
  current: Scope<unknown> | null;
  trace: TraceContext | undefined;
}

describe('QueueExecutor', () => {
  it('should execute jobs in order', async () => {
    const executor = new QueueExecutor(new MockScope());
    executor.start();
    const order: number[] = [];
    const p1 = executor.doJob(async () => { order.push(1); });
    const p2 = executor.doJob(async () => { order.push(2); });
    const p3 = executor.doJob(async () => { order.push(3); });
    await Promise.all([p1, p2, p3]);
    expect(order).toEqual([1, 2, 3]);
  });

  it('should resolve each job with its result', async () => {
    const executor = new QueueExecutor(new MockScope());
    executor.start();
    const p1 = executor.doJob(async () => 'a');
    const p2 = executor.doJob(async () => 'b');
    expect(await p1).toBe('a');
    expect(await p2).toBe('b');
  });

  it('should stop and wait for current job to finish', async () => {
    const executor = new QueueExecutor(new MockScope());
    executor.start();
    let jobDone = false;
    void executor.doJob(async () => {
      await new Promise((r) => setTimeout(r, 50));
      jobDone = true;
    });
    await executor.stop();
    expect(jobDone).toBe(true);
    expect(executor.isIdle).toBe(true);
  });

  it('should not execute error job as result', async () => {
    const executor = new QueueExecutor(new MockScope());
    executor.start();
    const p1 = executor.doJob(async () => { throw new Error('job error'); });
    await expect(p1).rejects.toThrow('job error');
  });

  it('should continue queue after error', async () => {
    const executor = new QueueExecutor(new MockScope());
    executor.start();
    const p1 = executor.doJob(async () => { throw new Error('fail'); });
    const p2 = executor.doJob(async () => 'ok');
    await expect(p1).rejects.toThrow();
    expect(await p2).toBe('ok');
  });

  it('should report isIdle when no jobs running', async () => {
    const executor = new QueueExecutor(new MockScope());
    executor.start();
    expect(executor.isIdle).toBe(true);
    await executor.doJob(async () => {});
    expect(executor.isIdle).toBe(true);
  });

  describe('job context', () => {
    const capture = (): IJobContext => ({
      chain: Context.chain().map(s => s.id),
      current: Context.current(),
      trace: Trace.current(),
    });

    it('should run jobs in the scope of the executor', async () => {
      const executorScope = new MockScope();
      const executor = new QueueExecutor(executorScope);
      executor.start();
      const seen: IJobContext[] = [];

      await executor.doJob(async () => { seen.push(capture()); });
      await executor.doJob(async () => { seen.push(capture()); });

      expect(seen[0].current).toBe(executorScope);
      expect(seen[1].current).toBe(executorScope);
    });

    it('should run a queued job in the context of its submitter, not of the one draining the queue', async () => {
      const executorScope = new MockScope();
      const executor = new QueueExecutor(executorScope);
      executor.start();

      const scopeA = new MockScope();
      const scopeB = new MockScope();
      const traceA = new InnerTraceContext();
      const traceB = new InnerTraceContext();
      const seen: IJobContext[] = [];

      // 第一个任务占住队列，后面提交的任务只能排队，由第一个任务的提交者负责依次执行
      let release: () => void = () => {};
      const first = Context.run(scopeA, () => Trace.run(traceA, () => executor.doJob(async () => {
        seen.push(capture());
        await new Promise<void>(resolve => { release = resolve; });
      })));
      const queued = Context.run(scopeB, () => Trace.run(traceB, () => executor.doJob(async () => {
        seen.push(capture());
      })));

      release();
      await Promise.all([first, queued]);

      expect(seen).toHaveLength(2);
      expect(seen[0].chain).toContain(scopeA.id);
      expect(seen[0].chain).not.toContain(scopeB.id);
      expect(seen[0].current).toBe(executorScope);
      expect(seen[0].trace).toBe(traceA);
      expect(seen[1].chain).toContain(scopeB.id);
      expect(seen[1].chain).not.toContain(scopeA.id);
      expect(seen[1].current).toBe(executorScope);
      expect(seen[1].trace).toBe(traceB);
    });
  });
});
