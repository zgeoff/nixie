import { SendRefusedError } from '@heynixie/kernel';
import type { AttemptContext } from '@heynixie/kernel';
import { P, match } from 'ts-pattern';
import { writeKeyRefused } from '../connection/write-key-refused.ts';
import { readService } from '../state/read-service.ts';
import type {
  CodingParts,
  CodingScope,
  ConnectedService,
  ServiceLine,
  ServiceReply,
} from '../types.ts';
import { ServiceSilentError } from './service-silent-error.ts';

export type CallContext = Pick<
  AttemptContext<CodingScope>,
  'network' | 'signal' | 'read' | 'write'
> & { readonly attempt?: number };

export type CallParts = Pick<CodingParts, 'service' | 'keys'>;

export type CallAnswer<Value> = Extract<ServiceReply<Value>, { kind: 'ok' | 'missing' }>;

interface Called {
  readonly line: ServiceLine;
  readonly service: NonNullable<CodingParts['service']>;
  readonly connected: ConnectedService;
}

// A refusal other than the key's ends a send at this attempt.
const LAST_ATTEMPT = 5;

// How long a send waits before it tries again with a key that the service refused.
const KEY_RETRY_MS = 60_000;

// Makes one call to the connected service. A key that it refuses stays marked until it takes the key
// again, and the call can go out later.
export async function runServiceCall<Value>(
  context: CallContext,
  parts: CallParts,
  call: (called: Called) => Promise<ServiceReply<Value>>,
): Promise<CallAnswer<Value>> {
  const connected = await context.read(readService);

  if (connected === null || parts.service === null) {
    throw new SendRefusedError('No coding service is connected.', { changed: 'nothing' });
  }

  const line = {
    url: connected.url,
    principal: connected.principal,
    network: context.network,
    key: parts.keys.seal(connected.keyRef),
    signal: context.signal,
  };

  const reply = await call({ line, service: parts.service, connected });

  const refused = reply.kind === 'key-refused' ? reply.reason : null;
  const isSilent = reply.kind === 'unknown' || reply.kind === 'refused';

  if (refused !== connected.keyRefused && !isSilent) {
    await context.write((tx) => writeKeyRefused(tx, connected.keyRef, refused));
  }

  return match<ServiceReply<Value>, CallAnswer<Value>>(reply)
    .with({ kind: P.union('ok', 'missing') }, (answered) => answered)
    .with({ kind: 'key-refused' }, () => {
      throw new SendRefusedError('The coding service refused its key, so connect it again.', {
        changed: 'nothing',
        canClear: true,
        retryAfterMs: KEY_RETRY_MS,
      });
    })
    .with({ kind: 'refused' }, (no) => {
      throw new SendRefusedError(`The coding service refused: ${no.reason}.`, {
        changed: 'nothing',
        canClear: no.canClear && (context.attempt ?? 1) < LAST_ATTEMPT,
      });
    })
    .with({ kind: 'unknown' }, (silent) => {
      throw new ServiceSilentError(silent.reason);
    })
    .exhaustive();
}
