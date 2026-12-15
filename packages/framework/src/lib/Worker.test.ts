import 'reflect-metadata';

import {afterEach, describe, expect, it, jest} from '@jest/globals';

import {WorkerState} from '../Enum.js';
import type {IWorkerOptions} from '../interface/config.js';
import type {JobExecutor} from '../utility/Executor.js';
import {Runtime} from './Runtime.js';
import {Trace} from './trace/Trace.js';
import type {TraceContext} from './trace/TraceContext.js';
import {Worker} from './Worker.js';

class IntervalWorker extends Worker {
  constructor() {
    super('interval-worker', {alias: 'test'} as IWorkerOptions);
  }

  protected async startup() {}
  protected async shutdown() {}

  runIntervalJob(executor: JobExecutor, timeMS: number) {
    return this.doJobInterval(executor, timeMS);
  }
}

describe('Worker', () => {
  describe('doJobInterval()', () => {
    let worker: IntervalWorker | undefined;
    let stopping: Promise<void> | undefined;

    afterEach(async () => {
      if (stopping)
        await stopping;
      if (worker && worker.state < WorkerState.Stopping)
        await worker.stop('test');
    });

    it('should give each run of the interval job its own root trace', async () => {
      worker = new IntervalWorker();
      await worker.start();
      const traces: (TraceContext | undefined)[] = [];

      await worker.runIntervalJob(async () => {
        traces.push(Trace.current());
        if (traces.length >= 3)
          stopping = worker!.stop('test');
      }, 5);

      expect(traces).toHaveLength(3);
      for (const trace of traces) {
        // 定时任务不在任何请求链路里，每次执行都是一条 trace 的根
        expect(trace?.parentSpanId).toBeUndefined();
        expect(trace?.finished).toBe(true);
      }
      expect(new Set(traces.map(t => t?.traceId)).size).toBe(3);
      expect(Trace.current()).toBeUndefined();
    });

    it('should log a failed interval job inside its trace', async () => {
      worker = new IntervalWorker();
      await worker.start();
      let jobTrace: TraceContext | undefined;
      let loggedTrace: TraceContext | undefined;
      const errorSpy = jest.spyOn(Runtime.frameLogger.category, 'error').mockImplementation(() => {
        loggedTrace = Trace.current();
      });

      try {
        await worker.runIntervalJob(async () => {
          jobTrace = Trace.current();
          stopping = worker!.stop('test');
          throw new Error('job failed');
        }, 5);
        await stopping;

        // 失败日志写在 span 里面，才能按 traceId 和这次执行的其它日志一起找到
        expect(errorSpy).toHaveBeenCalledTimes(1);
        expect((errorSpy.mock.calls[0][0] as Error).message).toBe('job failed');
        expect(jobTrace?.finished).toBe(true);
        expect(loggedTrace).toBe(jobTrace);
      } finally {
        errorSpy.mockRestore();
      }
    });
  });
});
