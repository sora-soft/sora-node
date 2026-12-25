import typia from 'typia';

import {RPCHeader} from '../../Const.js';
import {OPCode} from '../../Enum.js';
import {RPCErrorCode} from '../../ErrorCode.js';
import type {IRawNetPacket, IRawReqPacket, IRawResPacket} from '../../interface/rpc.js';
import {ErrorLevel, ExError} from '../../utility/ExError.js';
import {Utility} from '../../utility/Utility.js';
import type {Waiter} from '../../utility/Waiter.js';
import {Context} from '../context/Context.js';
import {WorkerScope} from '../context/scope/WorkerScope.js';
import {Logger} from '../logger/Logger.js';
import {Runtime} from '../Runtime.js';
import {RpcServerTraceContext} from '../trace/context/RpcServerTraceContext.js';
import {Trace} from '../trace/Trace.js';
import type {Connector} from './Connector.js';
import type {ListenerCallback} from './Listener.js';
import {RouteError} from './RouteError.js';
import {RPCError} from './RPCError.js';

export class PacketHandler {
  static async handleNetPacket(data: IRawNetPacket, connector: Connector, callback?: ListenerCallback, responseWaiter?: Waiter<IRawResPacket<unknown>>) {
    switch (data.opcode) {
      case OPCode.Request: {
        const fromId = data.headers[RPCHeader.RpcFromIdHeader] as string | undefined;
        const traceParent = data.headers[RPCHeader.RPCTraceParent] as string | undefined;
        const traceState = data.headers[RPCHeader.RPCTraceState] as string | undefined;

        // HTTP 入口层（如 HTTPListener）已为整个请求建立 trace 上下文时直接复用，保证中间件与
        // RPC handler 的日志、响应头落在同一个服务端 span 上
        const existingContext = connector.traceContext;
        const context = existingContext ?? RpcServerTraceContext.create(
          traceParent,
          traceState,
          PacketHandler.rpcSpanName('RPC Server', data.service, data.method)
        );

        const handle = async () => {
          if (!callback) {
            Runtime.frameLogger.warn('connector', {event: 'connector-response-not-enabled', session: connector.session});
            return;
          }

          const rpcId = data.headers[RPCHeader.RpcIdHeader] as string | undefined;
          const headers: Record<string, any> = {
            [RPCHeader.RpcIdHeader]: rpcId,
          };

          const workerScope = Context.find(WorkerScope);
          if (workerScope) {
            headers[RPCHeader.RpcServiceId] = workerScope.id;
          }
          // 回包带回服务端 span 的 traceparent，响应路径上没有追踪上下文的日志靠它关联到这次 RPC
          headers[RPCHeader.RPCTraceParent] = context.toRPCTraceParentHeader();

          const createErrorResPacket = (err: ExError) => {
            return {
              opcode: OPCode.Response,
              headers,
              payload: {
                error: {
                  code: err.code || RPCErrorCode.ErrRpcUnknown,
                  level: err.level || ErrorLevel.Unexpected,
                  name: err.name,
                  message: err.message,
                  args: err.args,
                },
                result: null,
              },
            } as IRawResPacket<null>;
          };
          try {
            let ret: IRawResPacket<unknown> | null = null;

            if (!typia.is<IRawReqPacket>(data)) {
              ret = createErrorResPacket(new RouteError(RPCErrorCode.ErrRpcBodyParseFailed, 'invalid request packet format', ErrorLevel.Expected));
              await connector.send(ret);
              return;
            }

            ret = await callback(data, connector.session, connector);

            if (ret === null)
              return;

            if (ret) {
              ret.headers = {
                ...ret.headers,
                ...headers,
              };
              await connector.send(ret);
            } else {
              throw new RPCError(RPCErrorCode.ErrRpcEmptyResponse, 'rpc empty response');
            }
          } catch (e) {
            const err = ExError.fromError(e as Error);
            Runtime.frameLogger.error('connector', err, {event: 'event-handle-data', fromServiceId: fromId, error: Logger.errorMessage(err)});
            await connector.send(createErrorResPacket(err));
          }
        };

        if (existingContext) {
          await handle();
        } else {
          await Trace.run(context, handle);
        }

        break;
      }
      case OPCode.Notify: {
        const traceParent = data.headers[RPCHeader.RPCTraceParent] as string | undefined;
        const traceState = data.headers[RPCHeader.RPCTraceState] as string | undefined;

        const existingContext = connector.traceContext;
        const context = existingContext ?? RpcServerTraceContext.create(
          traceParent,
          traceState,
          PacketHandler.rpcSpanName('RPC Server', data.service, data.method)
        );

        const handle = async () => {
          if (!callback) {
            Runtime.frameLogger.warn('connector', {event: 'connector-response-not-enabled', session: connector.session});
            return;
          }
          if (!typia.is<IRawReqPacket>(data)) {
            Runtime.frameLogger.warn('connector', {event: 'parse-body-failed', data});
            return;
          }
          await callback(data, connector.session, connector).catch((err) => {
            Runtime.frameLogger.error('connector', err, {event: 'handle-notify-error', error: Logger.errorMessage(err)});
          });
        };

        if (existingContext) {
          await handle();
        } else {
          await Trace.run(context, handle);
        }
        break;
      }
      case OPCode.Response: {
        if (!typia.is<IRawResPacket>(data)) {
          Runtime.frameLogger.warn('connector', {event: 'parse-body-failed', data});
          return;
        }

        if (!responseWaiter) {
          // 响应包在 socket 的异步上下文里处理，没有追踪上下文可用，所以显式打印回包带回的 traceparent
          Runtime.frameLogger.warn('connector', {event: 'receive-response-without-response-waiter', session: connector.session, traceParent: data.headers[RPCHeader.RPCTraceParent]});
          return;
        }

        if (!data.headers[RPCHeader.RpcIdHeader])
          return;

        let rpcId = data.headers[RPCHeader.RpcIdHeader] as number | string | undefined;
        if (Utility.isUndefined(rpcId))
          throw new RPCError(RPCErrorCode.ErrRpcIdNotFound, 'rpc id not found');

        if (typia.is<string>(rpcId)) {
          rpcId = parseInt(rpcId, 10);
        }

        responseWaiter.emit(rpcId, data);
        break;
      }
    }
  }

  private static rpcSpanName(prefix: string, service: unknown, method: unknown): string {
    const serviceName = typeof service === 'string' && service ? service : 'unknown';
    const methodName = typeof method === 'string' && method ? method : 'unknown';
    return `${prefix} ${serviceName}/${methodName}`;
  }
}
