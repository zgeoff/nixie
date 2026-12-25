import { z } from 'zod';
import type { CodingService, ServiceLine, ServiceReply } from '../types.ts';
import { standInWire } from './stand-in-wire.ts';

// The way to a stand-in service that another process serves, for a nixie that a check drives. Each
// call goes over the network of its work with the real key, so the rules, the contacts and the
// secrets all take part.
export function createStandInClient(): CodingService {
  return {
    readCursor: (line) => runCall(line, 'readCursor', {}, standInWire.values.readCursor),
    start: (line, brief, key) => runCall(line, 'start', { brief, key }, standInWire.values.start),
    read: (line, sessionID, options) =>
      runCall(line, 'read', { sessionID, options }, standInWire.values.read),
    list: (line, targets) => runCall(line, 'list', { targets }, standInWire.values.list),
    steer: (line, sessionID, text) =>
      runCall(line, 'steer', { sessionID, text }, standInWire.values.steer),
    message: (line, sessionID, text, key) =>
      runCall(line, 'message', { sessionID, text, key }, standInWire.values.message),
    stop: (line, sessionID) => runCall(line, 'stop', { sessionID }, standInWire.values.stop),
    readEvents: (line, options) =>
      runCall(line, 'readEvents', options, standInWire.values.readEvents),
  };
}

async function runCall<Value>(
  line: ServiceLine,
  call: keyof CodingService,
  input: object,
  value: z.ZodType<Value>,
): Promise<ServiceReply<Value>> {
  const reply = z.union([
    z.object({ kind: z.literal('ok'), value }),
    z.object({ kind: z.literal('missing') }),
    z.object({ kind: z.literal('refused'), reason: z.string(), canClear: z.boolean() }),
    z.object({ kind: z.literal('unknown'), reason: z.string() }),
  ]);

  try {
    const response = await line.network.fetch(new URL(call, line.url).href, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-principal': line.principal },
      body: JSON.stringify(input),
      secret: line.key,
      signal: line.signal,
    });

    if (response.status === 401) {
      return { kind: 'key-refused', reason: 'it does not know this key' };
    }

    const body: unknown = await response.json();

    return reply.parse(body);
  } catch {
    return { kind: 'unknown', reason: 'no answer came' };
  }
}
