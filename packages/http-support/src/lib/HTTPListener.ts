import http, {type IncomingMessage} from 'node:http';
import util from 'node:util';

import {type ExError, type ILabels, Listener, type ListenerCallback, ListenerState, Logger, RPCHeader, RpcServerTraceContext, Runtime, Time, Trace, Utility} from '@sora-soft/framework';
import type Koa from 'koa';
import typia from 'typia';
import {v4 as uuid} from 'uuid';

import {HTTPCodec} from './HTTPCodec.js';
import {HTTPConnector} from './HTTPConnector.js';
import {HTTPError} from './HTTPError.js';
import {HTTPErrorCode} from './HTTPErrorCode.js';

export interface IHTTPListenerOptions {
  portRange?: number[];
  port?: number;
  host: string;
  labels?: ILabels;
  exposeHost?: string;
}

class HTTPListener extends Listener {
  constructor(options: IHTTPListenerOptions, koa: Koa, callback: ListenerCallback, labels: ILabels = {}) {
    super(callback, [new HTTPCodec()], labels);

    typia.assert<IHTTPListenerOptions>(options);

    this.options_ = options;

    this.koa_ = koa;
    const handleRequest = this.koa_.callback();
    // 在 Koa 中间件之前建立请求级 trace 上下文：CORS 拒绝、健康检查、OPTIONS、body 解析失败
    // 等早退路径也能写入 traceId 日志，并统一在响应头回传 traceparent
    this.httpServer_ = http.createServer((req, res) => {
      const context = RpcServerTraceContext.create(
        HTTPListener.headerValue(req.headers[RPCHeader.RPCTraceParent]),
        HTTPListener.headerValue(req.headers[RPCHeader.RPCTraceState]),
        HTTPListener.spanName(req)
      );
      res.setHeader(RPCHeader.RPCTraceParent, context.toRPCTraceParentHeader());
      void Trace.run(context, async () => {
        await handleRequest(req, res);
      }).catch(Utility.null);
    });
    this.usePort_ = 0;
    this.installKoa();
  }

  private static headerValue(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value[0] : value;
  }

  private static spanName(req: IncomingMessage): string {
    const method = (req.method ?? 'GET').toUpperCase();
    try {
      const url = new URL(req.url ?? '/', 'http://http-listener.local');
      return `HTTP ${method} ${url.pathname}`;
    } catch {
      return `HTTP ${method}`;
    }
  }

  get metaData() {
    return {
      id: this.id,
      protocol: 'http',
      endpoint: this.endpoint,
      state: this.state,
      labels: this.labels,
      codecs: this.codecs_.map(c => c.code),
    };
  }

  get endpoint() {
    return `${this.options_.exposeHost || this.options_.host}:${this.usePort_}`;
  }

  get version() {
    return __VERSION__;
  }

  private installKoa() {
    this.koa_.use(async (ctx, next) => {
      const requestSession = ctx.cookies.get('sora-http-session');
      const session = requestSession || ctx.headers['sora-http-session'] as string || uuid();

      const connector = new HTTPConnector(ctx);
      const currentTrace = Trace.current();
      if (currentTrace instanceof RpcServerTraceContext)
        connector.traceContext = currentTrace;
      this.newConnector(session, connector);
      await connector.handleCtx();

      await connector.promise;
      await next();
    });
  }

  protected async listen() {
    if (this.options_.portRange)
      await this.listenRange(this.options_.portRange[0], this.options_.portRange[1]);

    if (this.options_.port) {
      this.usePort_ = this.options_.port;

      await util.promisify<number, string, void>(this.httpServer_.listen.bind(this.httpServer_) as (port: number, host: string) => void)(this.usePort_, this.options_.host);

    }

    this.httpServer_.on('error', (err: ExError) => {
      this.onServerError(err);
    });

    return {
      id: this.id,
      protocol: 'http',
      endpoint: this.endpoint,
      labels: this.labels,
      codecs: this.codecs_.map(c => c.code),
    };
  }

  private onServerError(err: Error) {
    this.lifeCycle_.setState(ListenerState.Error);
    Runtime.frameLogger.error('listener.http', err, {event: 'http-server-on-error', error: Logger.errorMessage(err)});
  }

  protected listenRange(min: number, max: number) {
    this.usePort_ = min;
    return new Promise<void>((resolve, reject) => {
      const onError = async (err: ExError) => {
        if (err.code === 'EADDRINUSE') {
          this.usePort_ = this.usePort_ + Utility.randomInt(0, 5);
          if (this.usePort_ > max) {
            reject(new HTTPError(HTTPErrorCode.ErrNoAvailablePort, 'ERR_NO_AVAILABLE_PORT'));
            return;
          }

          await Time.timeout(100);

          this.httpServer_.listen(this.usePort_, this.options_.host);
        } else {
          throw err;
        }
      };

      this.httpServer_.on('error', onError);

      this.httpServer_.once('listening', () => {
        this.httpServer_.removeListener('error', onError);

        this.httpServer_.on('error', (err: ExError) => {
          this.onServerError(err);
        });
        resolve();
      });

      this.httpServer_.listen(this.usePort_, this.options_.host);
    });
  }

  protected async shutdown() {
    await util.promisify(this.httpServer_.close.bind(this.httpServer_) as () => void)();
  }

  get httpServer() {
    return this.httpServer_;
  }

  private httpServer_: http.Server;
  private koa_: Koa;
  private options_: IHTTPListenerOptions;
  private usePort_: number;
}

export {HTTPListener};

