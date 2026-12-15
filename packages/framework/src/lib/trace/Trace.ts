import {AsyncLocalStorage} from 'node:async_hooks';

import type {TraceContext} from './TraceContext.js';

export class Trace {
  // store 允许为 undefined：回到"没有追踪上下文"的状态也是一种合法的恢复结果
  private static storage_ = new AsyncLocalStorage<TraceContext | undefined>();

  static run<R>(context: TraceContext, callback: () => R): R {
    return context.run(this.storage_, callback);
  }

  // 回到一个已有的追踪上下文，不会触发 span 的 start/end，用于跨过异步链断裂的地方（如第三方库的回调）
  static resume<R>(context: TraceContext | undefined, callback: () => R): R {
    return this.storage_.run(context, callback);
  }

  static current() {
    return this.storage_.getStore();
  }
}
