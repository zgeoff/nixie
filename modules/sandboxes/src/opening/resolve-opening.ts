import { SendRefusedError, checkAttempt } from '@heynixie/kernel';
import type { FeatureNetwork, ServiceContext } from '@heynixie/kernel';
import type { NetworkAccess } from '@heynixie/sandbox';
import type { OpenOptions, OpenedNetwork } from '../types.ts';

export interface OpenedKind {
  // <feature>.<name>, such as press.run.
  readonly name: string;
  readonly feature: string;
  readonly network: NetworkAccess;
}

// What an opening may do, and when it ends.
export interface Opening {
  // Undefined for one that nothing but its close ends.
  readonly signal: AbortSignal | undefined;
  readonly opened: OpenedNetwork | null;
}

// Checks what a sandbox is opened for, and throws when that may not open it.
export async function resolveOpening(
  kind: OpenedKind,
  options: OpenOptions,
  readDoneContacts: ServiceContext['readDoneContacts'],
): Promise<Opening> {
  const isPublic = kind.network !== 'none';

  if (options.attempt !== undefined) {
    const checked = checkAttempt(options.attempt);

    if (isPublic && checked.contacts !== 'any') {
      throw buildRefusal(kind.name);
    }

    return buildOpening(options, checked.signal, options.attempt.network);
  }

  if (options.action !== undefined) {
    const contacts = await readDoneContacts({ feature: kind.feature, actionID: options.action });

    if (contacts !== 'any') {
      throw buildRefusal(kind.name);
    }

    return buildOpening(options, null, null);
  }

  if (isPublic) {
    throw buildRefusal(kind.name);
  }

  return options.step === undefined
    ? buildOpening(options, null, null)
    : buildOpening(options, options.step.stopped, options.step.network);
}

// Nothing went out, so a send that opens it in its attempt ends as refused and never as unknown.
function buildRefusal(name: string): Error {
  return new SendRefusedError(
    `${name} opens only for a send attempt, or a finished action of its own feature, whose impact says contacts: 'any'`,
    { changed: 'nothing' },
  );
}

function buildOpening(
  options: OpenOptions,
  ended: AbortSignal | null,
  network: FeatureNetwork | null,
): Opening {
  const signals = [ended, options.signal].filter((signal) => signal instanceof AbortSignal);
  const [first] = signals;

  return {
    signal: signals.length > 1 ? AbortSignal.any(signals) : first,
    opened: network === null ? null : { network },
  };
}
