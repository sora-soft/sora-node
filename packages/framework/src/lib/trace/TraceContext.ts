import type {AsyncLocalStorage} from 'node:async_hooks';
import crypto from 'node:crypto';
import diagnostics from 'node:diagnostics_channel';

import {DiagnosticsChannel} from '../../Const.js';
import {TraceErrorCode} from '../../ErrorCode.js';
import {ExError} from '../../utility/ExError.js';
import {NanoTime} from '../../utility/Utility.js';
import {Trace} from './Trace.js';
import {TraceError} from './TraceError.js';

export interface ITraceScopeStore {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  traceState: TraceState;
}

export const invalidTraceId = '00000000000000000000000000000000';
export const invalidSpanId = '0000000000000000';

export enum TraceFlag {
  Sampled = 1,
  NotSampled = 0,
}

export interface ITraceContextOptions {
  /** span 名称，写入日志用于标识当前 span */
  name?: string;
  /** 不继承当前 AsyncLocalStorage 中的 trace，强制创建 root trace */
  root?: boolean;
}

class TraceIdGenerator {
  static generateTraceId(): string {
    let traceId = crypto.randomBytes(16).toString('hex');
    while (traceId === invalidTraceId) {
      traceId = crypto.randomBytes(16).toString('hex');
    }

    return traceId;
  }

  static generateSpanId(): string {
    let spanId = crypto.randomBytes(8).toString('hex');

    while (spanId === invalidSpanId) {
      spanId = crypto.randomBytes(8).toString('hex');
    }

    return spanId;
  }
}

export class TraceState {
  private static readonly MaxKeyValuePairs = 32;
  private static readonly MaxHeaderLength = 512;
  private static readonly MaxLongEntryLength = 128;
  private static readonly SimpleKeyPattern = /^[a-z][a-z0-9_\-*/]{0,255}$/;
  private static readonly TenantKeyPattern = /^[a-z0-9][a-z0-9_\-*/]{0,240}$/;
  private static readonly SystemKeyPattern = /^[a-z][a-z0-9_\-*/]{0,13}$/;
  private static readonly ValuePattern = /^[\x21-\x2b\x2d-\x3c\x3e-\x7e]{1,256}$/;

  private states: Array<{ key: string; value: string }> = [];

  constructor(headerValue?: string) {
    if (headerValue) {
      this.parse(headerValue);
    }
  }

  private static isValidKey(key: string): boolean {
    if (TraceState.SimpleKeyPattern.test(key))
      return true;
    // W3C 多租户 key：tenant-id '@' system-id
    const atIndex = key.indexOf('@');
    if (atIndex === -1 || key.indexOf('@', atIndex + 1) !== -1)
      return false;
    const tenant = key.substring(0, atIndex);
    const system = key.substring(atIndex + 1);
    return TraceState.TenantKeyPattern.test(tenant) && TraceState.SystemKeyPattern.test(system);
  }

  private static isValidValue(value: string): boolean {
    return TraceState.ValuePattern.test(value);
  }

  private parse(headerValue: string): void {
    const pairs = headerValue.split(',').map(s => s.trim()).filter(s => s.length > 0);

    for (const pair of pairs) {
      const equalIndex = pair.indexOf('=');
      if (equalIndex === -1) continue; // 非法格式，忽略

      const key = pair.substring(0, equalIndex).trim();
      const value = pair.substring(equalIndex + 1).trim();
      if (!TraceState.isValidKey(key) || !TraceState.isValidValue(value))
        continue;
      // 每个 key 只允许一条；重复成员直接丢弃（保留先出现的一条）
      if (this.states.some(s => s.key === key))
        continue;
      if (this.states.length >= TraceState.MaxKeyValuePairs)
        break;
      this.states.push({key, value});
    }
    this.truncate();
  }

  private truncate(): void {
    while (this.states.length > TraceState.MaxKeyValuePairs) {
      this.states.pop();
    }
    while (this.states.length > 0 && this.serialize().length > TraceState.MaxHeaderLength) {
      // 优先移除超长成员（>128 字符），再从末尾截断，保持整条成员完整
      const longIndex = this.states.findIndex(s => s.key.length + 1 + s.value.length > TraceState.MaxLongEntryLength);
      if (longIndex !== -1) {
        this.states.splice(longIndex, 1);
      } else {
        this.states.pop();
      }
    }
  }

  serialize(): string {
    return this.states.map(s => `${s.key}=${s.value}`).join(',');
  }

  get(key: string): string | undefined {
    const state = this.states.find(s => s.key === key);
    return state?.value;
  }

  set(key: string, value: string): void {
    if (!TraceState.isValidKey(key) || !TraceState.isValidValue(value))
      return;

    this.remove(key);
    this.states.unshift({key, value});
    this.truncate();
  }

  remove(key: string): void {
    const index = this.states.findIndex(s => s.key === key);
    if (index !== -1) {
      this.states.splice(index, 1);
    }
  }

  isEmpty(): boolean {
    return this.states.length === 0;
  }
}

export abstract class TraceContext {
  static startChannel = diagnostics.channel(DiagnosticsChannel.TraceStartChannel);
  static endChannel = diagnostics.channel(DiagnosticsChannel.TraceEndChannel);

  constructor(traceId?: string, parentSpanId?: string, flags?: number, traceState?: string, options?: ITraceContextOptions) {
    if (!parentSpanId && !options?.root) {
      const parent = Trace.current();
      if (parent) {
        parentSpanId = parent.spanId;
        traceId = parent.traceId;
      }
    }
    if (!traceId) {
      traceId = TraceIdGenerator.generateTraceId();
    }

    this.traceId_ = traceId;
    this.spanId_ = TraceIdGenerator.generateSpanId();
    this.parentSpanId_ = parentSpanId;
    this.traceState_ = new TraceState(traceState);
    // W3C 只定义 sampled 位，其余 flags 位在出站时必须为 0
    this.flags_ = TraceContext.normalizeFlags(flags);
    this.name_ = options?.name;
    this.startNanoTime_ = 0n;
    this.endNanoTime_ = 0n;
    this.attribute_ = new Map();
  }

  private static normalizeFlags(flags?: number): TraceFlag {
    return ((flags ?? TraceFlag.Sampled) & TraceFlag.Sampled) as TraceFlag;
  }

  toRPCTraceParentHeader() {
    return `00-${this.traceId}-${this.spanId}-${this.flags_.toString(16).padStart(2, '0')}`;
  }

  toRPCTraceStateHeader() {
    return this.traceState_.serialize();
  }

  run<R>(storage: AsyncLocalStorage<TraceContext | undefined>, callback: () => R): R {
    this.onStart();
    let ret: R;
    try {
      ret = storage.run(this, callback);
    } catch (err) {
      this.onError(ExError.fromError(err as Error));
      this.onEnd();
      throw err;
    }

    if (ret instanceof Promise) {
      // 返回的 promise 在 span 结束之后才落定，调用方的续体里看到的是已经结束的 span
      return ret.then(
        (result) => {
          this.onEnd();
          return result;
        },
        (err) => {
          this.onError(err);
          this.onEnd();
          throw err;
        }
      ) as unknown as R;
    }

    this.onEnd();
    return ret;
  }

  private onStart() {
    // 一个 TraceContext 只能运行一次，运行期间再次 start 同样拒绝
    if (this.startNanoTime_) {
      throw new TraceError(TraceErrorCode.ErrDuplicateScopeStart, 'trace scope.start can only be called once');
    }
    this.startNanoTime_ = NanoTime.now();
    if (TraceContext.startChannel.hasSubscribers) {
      TraceContext.startChannel.publish(this);
    }
  }

  private onEnd() {
    if (this.endNanoTime_) {
      throw new TraceError(TraceErrorCode.ErrDuplicateTraceEnd, 'trace scope.end can only be called once');
    }
    this.endNanoTime_ = NanoTime.now();
    if (TraceContext.endChannel.hasSubscribers) {
      TraceContext.endChannel.publish(this);
    }
  }

  private onError(err: ExError) {
    this.error_ = err;
  }

  get traceId() {
    return this.traceId_;
  }

  get spanId() {
    return this.spanId_;
  }

  get parentSpanId() {
    return this.parentSpanId_;
  }

  get flags() {
    return this.flags_;
  }

  set flags(value: TraceFlag) {
    this.flags_ = TraceContext.normalizeFlags(value);
  }

  get name() {
    return this.name_;
  }

  get finished() {
    return this.endNanoTime_ > 0n;
  }

  get durationMs() {
    if (!this.startNanoTime_)
      return 0;
    const endNanoTime = this.endNanoTime_ || NanoTime.now();
    return Math.max(0, Math.round(Number(endNanoTime - this.startNanoTime_) / 1_000_000));
  }

  get traceState() {
    return this.traceState_;
  }

  get startNanoTime() {
    return this.startNanoTime_;
  }

  get endNanoTime() {
    return this.endNanoTime_;
  }

  get error() {
    return this.error_;
  }

  get attribute() {
    return this.attribute_;
  }

  private traceId_: string;
  private spanId_: string;
  private parentSpanId_?: string;
  private traceState_: TraceState;
  private flags_: TraceFlag;
  private name_?: string;
  private startNanoTime_: bigint;
  private endNanoTime_: bigint;
  private error_?: ExError;
  private attribute_: Map<string, string>;
}
