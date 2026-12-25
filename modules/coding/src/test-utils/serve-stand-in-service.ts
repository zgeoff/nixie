import { isOneOf } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { CodingService, ServiceReply } from '../types.ts';
import type { StandInLine, StandInService } from './create-stand-in-service.ts';
import { standInWire } from './stand-in-wire.ts';

export interface ServedStandIn {
  readonly url: string;
  readonly stop: () => Promise<void>;
}

const CALLS = [
  'readCursor',
  'start',
  'read',
  'list',
  'steer',
  'message',
  'stop',
  'readEvents',
] as const;

// Serves a stand-in service on this machine, as another process does for a nixie that a check drives.
export function serveStandInService(standIn: StandInService): ServedStandIn {
  const answerCall = async (request: Request): Promise<Response> => {
    const call = new URL(request.url).pathname.slice(1);

    if (!isOneOf(call, CALLS)) {
      return new Response(null, { status: 404 });
    }

    if (!/^bearer .+/iu.test(request.headers.get('authorization') ?? '')) {
      return new Response(null, { status: 401 });
    }

    const line = {
      principal: request.headers.get('x-principal') ?? '',
      signal: request.signal,
    };

    const body: unknown = await request.json();
    const reply = await runStandInCall(standIn, call, line, body);

    return Response.json(reply);
  };

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 0, fetch: answerCall });

  return {
    url: server.url.href,
    stop: () => server.stop(true),
  };
}

function runStandInCall(
  standIn: StandInService,
  call: keyof CodingService,
  line: StandInLine,
  body: unknown,
): Promise<ServiceReply<unknown>> {
  const service = standIn.service;

  return match(call)
    .with('readCursor', () => service.readCursor(line))
    .with('start', () => {
      const input = standInWire.inputs.start.parse(body);

      return service.start(line, input.brief, input.key);
    })
    .with('read', () => {
      const input = standInWire.inputs.read.parse(body);

      return service.read(line, input.sessionID, input.options);
    })
    .with('list', () => {
      const input = standInWire.inputs.list.parse(body);

      return service.list(line, input.targets);
    })
    .with('steer', () => {
      const input = standInWire.inputs.steer.parse(body);

      return service.steer(line, input.sessionID, input.text);
    })
    .with('message', () => {
      const input = standInWire.inputs.message.parse(body);

      return service.message(line, input.sessionID, input.text, input.key);
    })
    .with('stop', () => {
      const input = standInWire.inputs.stop.parse(body);

      return service.stop(line, input.sessionID);
    })
    .with('readEvents', () => {
      const input = standInWire.inputs.readEvents.parse(body);

      return service.readEvents(line, input);
    })
    .exhaustive();
}
