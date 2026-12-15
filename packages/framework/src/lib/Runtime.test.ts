import 'reflect-metadata';

import {describe, expect, it} from '@jest/globals';

import type {IWorkerOptions} from '../interface/config.js';
import {Runtime} from './Runtime.js';
import {Trace} from './trace/Trace.js';
import type {TraceContext} from './trace/TraceContext.js';
import {Worker} from './Worker.js';

class CommandWorker extends Worker {
  commandArgs: unknown[] = [];
  commandTrace: TraceContext | undefined;
  shouldFail = false;

  constructor() {
    super('command-worker', {alias: 'test'} as IWorkerOptions);
  }

  protected async startup() {}
  protected async shutdown() {}

  async runCommand(...args: unknown[]) {
    this.commandArgs = args;
    this.commandTrace = Trace.current();
    if (this.shouldFail)
      throw new Error('command failed');
    return true;
  }
}

describe('Runtime', () => {
  describe('runCommand()', () => {
    it('should run a command inside its own root trace', async () => {
      const worker = new CommandWorker();

      const result = await Runtime.runCommand(worker, 'migrate', '--dry-run');

      expect(result).toBe(true);
      expect(worker.commandArgs).toEqual(['migrate', '--dry-run']);
      // 命令是一次独立的执行入口，它的 trace 是根
      expect(worker.commandTrace?.parentSpanId).toBeUndefined();
      expect(worker.commandTrace?.finished).toBe(true);
      expect(Trace.current()).toBeUndefined();
    });

    it('should propagate a command failure after the trace has ended', async () => {
      const worker = new CommandWorker();
      worker.shouldFail = true;

      await expect(Runtime.runCommand(worker)).rejects.toThrow('command failed');

      expect(worker.commandTrace?.finished).toBe(true);
    });
  });
});
