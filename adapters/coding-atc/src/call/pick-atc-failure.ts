import type { Failure } from '../types.ts';
import { isUnkeyedAct, pickATCReply } from './pick-atc-reply.ts';

// What is known about a call that threw.
export interface ThrownCall {
  // The gateway's name for it, such as session.spawn.
  readonly procedure: string;

  // It sent a key that makes a repeat safe.
  readonly isKeyed: boolean;
}

// atc's own errors keep their code. The client itself names an HTTP status in capitals. Anything else
// came from the network, after the request may have left.
export function pickATCFailure(error: unknown, call: ThrownCall): Failure {
  const code = findORPCCode(error);

  if (code === null) {
    return { kind: 'unknown', reason: 'connection_lost' };
  }

  if (code === 'UNAUTHORIZED') {
    return { kind: 'key-refused', reason: 'it does not take this key' };
  }

  if (code === 'FORBIDDEN') {
    return { kind: 'refused', canClear: false, reason: 'forbidden' };
  }

  // A proxy can answer with an error after the gateway did what the call asked.
  if (code === code.toUpperCase()) {
    return call.isKeyed || isUnkeyedAct(call.procedure)
      ? { kind: 'unknown', reason: 'gateway_failed' }
      : { kind: 'refused', canClear: true, reason: 'gateway_failed' };
  }

  return pickATCReply({ code, isKeyed: call.isKeyed, procedure: call.procedure });
}

// The code of an error that oRPC raised, which carries defined and code. A socket's error has a code
// alone.
function findORPCCode(error: unknown): string | null {
  if (!(error instanceof Error)) {
    return null;
  }

  const code: unknown = Reflect.get(error, 'code');
  const defined: unknown = Reflect.get(error, 'defined');

  return typeof code === 'string' && typeof defined === 'boolean' ? code : null;
}
