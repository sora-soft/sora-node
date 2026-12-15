import 'reflect-metadata';
import '../../lib/codec/JsonBufferCodec.js';

import {afterEach, describe, expect, it, jest} from '@jest/globals';

import {RPCHeader} from '../../Const.js';
import {OPCode} from '../../Enum.js';
import type {IRawNetPacket, IRawReqPacket, IRawResPacket} from '../../interface/rpc.js';
import {MockConnector} from '../../test/tools/mock/MockConnector.js';
import {Waiter} from '../../utility/Waiter.js';
import {Runtime} from '../Runtime.js';
import {Trace} from '../trace/Trace.js';
import type {TraceContext} from '../trace/TraceContext.js';
import {PacketHandler} from './PacketHandler.js';

const traceParent = '00-0123456789abcdef0123456789abcdef-abcdef0123456789-01';

describe('PacketHandler', () => {
  const connectors: MockConnector[] = [];

  afterEach(async () => {
    for (const c of connectors) {
      await c.off().catch(() => {});
    }
    connectors.length = 0;
  });

  async function createPair(): Promise<[MockConnector, MockConnector]> {
    const [a, b] = await MockConnector.pair();
    connectors.push(a, b);
    return [a, b];
  }

  describe('Request dispatch', () => {
    it('should dispatch Request to callback and send response', async () => {
      const [server, client] = await createPair();

      const callback = async (packet: IRawNetPacket) => {
        return {
          opcode: OPCode.Response,
          headers: {},
          payload: {error: null, result: (packet as any).payload},
        } as IRawResPacket;
      };

      let received: any = null;
      client.dataSubject.subscribe(data => { received = data; });

      await PacketHandler.handleNetPacket({
        opcode: OPCode.Request,
        method: 'echo',
        service: 'test',
        headers: {[RPCHeader.RpcIdHeader]: 'rpc-1'},
        payload: {msg: 'hello'},
      }, server, callback);

      await new Promise(r => setTimeout(r, 50));
      expect(received).toBeDefined();
      expect(received.payload.result).toEqual({msg: 'hello'});
      expect(received.headers[RPCHeader.RpcIdHeader]).toBe('rpc-1');
    });

    it('should send error response when callback throws', async () => {
      const [server, client] = await createPair();

      const callback = async () => {
        throw new Error('handler failed');
      };

      let received: any = null;
      client.dataSubject.subscribe(data => { received = data; });

      await PacketHandler.handleNetPacket({
        opcode: OPCode.Request,
        method: 'fail',
        service: 'test',
        headers: {[RPCHeader.RpcIdHeader]: 'rpc-2'},
        payload: {},
      }, server, callback);

      await new Promise(r => setTimeout(r, 50));
      expect(received).toBeDefined();
      expect(received.payload.error).toBeDefined();
      expect(received.payload.error.name).toBe('Error');
    });
  });

  describe('Notify dispatch', () => {
    it('should dispatch Notify to callback without response', async () => {
      const [server, _client] = await createPair();
      let called = false;

      const callback = async (packet: IRawNetPacket) => {
        if (packet.opcode === OPCode.Notify) {
          called = true;
        }
        return null;
      };

      await PacketHandler.handleNetPacket({
        opcode: OPCode.Notify,
        method: 'onEvent',
        service: 'test',
        headers: {},
        payload: {event: 'test'},
      }, server, callback);

      expect(called).toBe(true);
    });
  });

  describe('Response Waiter matching', () => {
    it('should emit response to waiter by rpcId', async () => {
      const [server, _client] = await createPair();
      const waiter = new Waiter<IRawResPacket>();
      const wait = waiter.wait(5000);

      await PacketHandler.handleNetPacket({
        opcode: OPCode.Response,
        headers: {[RPCHeader.RpcIdHeader]: wait.id.toString()},
        payload: {error: null, result: 42},
      }, server, undefined, waiter);

      const res = await wait.promise;
      expect(res.payload.result).toBe(42);
      waiter.clear();
    });

    it('should ignore response without waiter', async () => {
      const [server, _client] = await createPair();
      await PacketHandler.handleNetPacket({
        opcode: OPCode.Response,
        headers: {[RPCHeader.RpcIdHeader]: '999'},
        payload: {error: null, result: 42},
      }, server);
    });
  });

  describe('Trace span creation', () => {
    it('should create trace context from Request headers', async () => {
      const [server, _client] = await createPair();
      let callbackCalled = false;
      const callback = async () => {
        callbackCalled = true;
        return null;
      };

      await PacketHandler.handleNetPacket({
        opcode: OPCode.Request,
        method: 'test',
        service: 'test',
        headers: {
          [RPCHeader.RpcIdHeader]: 'rpc-3',
          [RPCHeader.RPCTraceParent]: traceParent,
        },
        payload: {},
      }, server, callback);

      expect(callbackCalled).toBe(true);
    });

    it('should make the server span available to the callback', async () => {
      const [server, _client] = await createPair();
      let serverSpan: TraceContext | undefined;
      const callback = async () => {
        serverSpan = Trace.current();
        return null;
      };

      await PacketHandler.handleNetPacket({
        opcode: OPCode.Request,
        method: 'test',
        service: 'test',
        headers: {[RPCHeader.RpcIdHeader]: 'rpc-4', [RPCHeader.RPCTraceParent]: traceParent},
        payload: {},
      }, server, callback);

      expect(serverSpan?.traceId).toBe('0123456789abcdef0123456789abcdef');
      expect(serverSpan?.parentSpanId).toBe('abcdef0123456789');
      expect(serverSpan?.finished).toBe(true);
    });
  });

  describe('response traceparent', () => {
    const request = (rpcId: string, headers: Record<string, string> = {}): IRawReqPacket => ({
      opcode: OPCode.Request,
      method: 'test',
      service: 'test',
      headers: {[RPCHeader.RpcIdHeader]: rpcId, ...headers},
      payload: {},
    });

    const echo = async (packet: IRawNetPacket): Promise<IRawResPacket> => ({opcode: OPCode.Response, headers: {}, payload: {error: null, result: (packet as any).payload}});

    it('should bring the server span back in the response headers', async () => {
      const [server, client] = await createPair();
      let received: any = null;
      client.dataSubject.subscribe(data => { received = data; });
      let serverSpan: TraceContext | undefined;
      const callback = async (packet: IRawNetPacket) => {
        serverSpan = Trace.current();
        return echo(packet);
      };

      await PacketHandler.handleNetPacket(request('rpc-t1', {[RPCHeader.RPCTraceParent]: traceParent}), server, callback);
      await new Promise(r => setTimeout(r, 50));

      expect(received.headers[RPCHeader.RPCTraceParent]).toBe(serverSpan!.toRPCTraceParentHeader());
      // 沿用调用方的 trace，span 是服务端自己生成的
      expect(received.headers[RPCHeader.RPCTraceParent]).toMatch(/^00-0123456789abcdef0123456789abcdef-[0-9a-f]{16}-01$/);
    });

    it('should bring traceparent back on an error response', async () => {
      const [server, client] = await createPair();
      let received: any = null;
      client.dataSubject.subscribe(data => { received = data; });
      const callback = async () => {
        throw new Error('handler failed');
      };

      await PacketHandler.handleNetPacket(request('rpc-t2', {[RPCHeader.RPCTraceParent]: traceParent}), server, callback);
      await new Promise(r => setTimeout(r, 50));

      expect(received.payload.error).toBeDefined();
      expect(received.headers[RPCHeader.RPCTraceParent]).toMatch(/^00-0123456789abcdef0123456789abcdef-[0-9a-f]{16}-01$/);
    });

    it('should create a trace and bring it back when the request has no traceparent', async () => {
      const [server, client] = await createPair();
      let received: any = null;
      client.dataSubject.subscribe(data => { received = data; });
      const callback = async (packet: IRawNetPacket) => echo(packet);

      await PacketHandler.handleNetPacket(request('rpc-t3'), server, callback);
      await new Promise(r => setTimeout(r, 50));

      expect(received.headers[RPCHeader.RPCTraceParent]).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
    });

    it('should log the traceparent of a response that has no waiter', async () => {
      const [server, _client] = await createPair();
      const warnSpy = jest.spyOn(Runtime.frameLogger, 'warn').mockImplementation(() => {});

      try {
        await PacketHandler.handleNetPacket({
          opcode: OPCode.Response,
          headers: {[RPCHeader.RpcIdHeader]: '999', [RPCHeader.RPCTraceParent]: traceParent},
          payload: {error: null, result: 42},
        }, server);

        // 响应包没有追踪上下文，日志里只能靠回包带回的 traceparent 关联到这次 RPC
        expect(warnSpy).toHaveBeenCalledWith('connector', expect.objectContaining({
          event: 'receive-response-without-response-waiter',
          traceParent,
        }));
      } finally {
        warnSpy.mockRestore();
      }
    });
  });
});
