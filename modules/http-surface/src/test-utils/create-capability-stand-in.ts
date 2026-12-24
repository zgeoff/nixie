import type { WireActionResult } from '@heynixie/contract';
import type { ActionID } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import type {
  DigestResult,
  EventEnvelope,
  Listing,
  OperationCapability,
  Presence,
} from '../types.ts';

export interface StandInOperation {
  readonly listing: Omit<Listing, 'operation' | 'toolName' | 'effects'>;
  readonly run: (input: unknown, presence: Presence | null) => WireActionResult;

  // How the operation reads its input. Left out for one that takes none.
  readonly parse?: (input: unknown) => unknown;

  // Left out for an operation whose result is kept.
  readonly isResultKept?: false;
}

interface StandInAct {
  readonly operation: string;
  readonly input: unknown;
  readonly presence: Presence | null;
  readonly once: string | null;
}

export interface CapabilityStandIn extends OperationCapability {
  // Appends an event to the stand-in's log and hands it to every follower.
  readonly append: (event: Pick<EventEnvelope, 'kind' | 'subject' | 'clear'>) => EventEnvelope;
  readonly readHeadSeq: () => Promise<number>;

  // Every operation, as a session's client is shown them.
  readonly listOffered: () => readonly Listing[];

  // How many events the capability's follow has handed out, across every follower.
  readonly readFollowedCount: () => number;

  // Every act the capability ran, in order, with the presence the transport verified for it.
  readonly acts: readonly StandInAct[];
}

// A capability over an in-memory log, for the transport's tests. The kernel's real capability
// replaces it in the distribution's tests.
export function createCapabilityStandIn(
  operations: Readonly<Record<string, StandInOperation>>,
): CapabilityStandIn {
  const log: EventEnvelope[] = [];
  const acts: StandInAct[] = [];

  // What each key's action became, by operation and key.
  const kept = new Map<string, WireActionResult>();
  const waiters = new Set<() => void>();

  let followedCount = 0;

  const findListing = (name: string): Listing | null => {
    const item = operations[name];

    return item === undefined
      ? null
      : {
          operation: name,
          toolName: name.replaceAll('.', '_'),
          description: item.listing.description,
          input: item.listing.input,
          output: item.listing.output,
          refusal: item.listing.refusal,
          effects: [name],
        };
  };

  return {
    acts,
    findListing,
    listOffered: () => Object.keys(operations).flatMap((name) => findListing(name) ?? []),
    actByName: (name, input, options) => {
      const once = options?.once ?? null;
      const earlier = once === null ? undefined : kept.get(`${name} ${once}`);

      if (earlier !== undefined) {
        return Promise.resolve(earlier);
      }

      acts.push({ operation: name, input, presence: options?.presence ?? null, once });

      const operation = operations[name];

      const result: WireActionResult =
        operation === undefined
          ? { kind: 'unreachable', operation: name }
          : operation.run(input, options?.presence ?? null);

      // The kernel names the action in the write that starts it, and none for an act it denied.
      if ('actionID' in result && result.kind !== 'denied') {
        options?.onStarted?.(toTagged<ActionID>(result.actionID));
      }

      // A press that a tap would lift keeps its key free, as the kernel leaves it.
      const isRetryable = result.kind === 'denied' && result.canRetry === true;

      if (once !== null && !isRetryable) {
        kept.set(`${name} ${once}`, result);
      }

      return Promise.resolve(result);
    },
    isResultKept: (name) => operations[name]?.isResultKept !== false,
    findAction: (name, once) => Promise.resolve(kept.get(`${name} ${once}`) ?? null),
    digest: (name, input): DigestResult => ({
      kind: 'parsed',
      inputDigest: `digest-of-${name}`,
      input: operations[name]?.parse?.(input) ?? {},
    }),
    async *follow(afterSeq, signal) {
      let cursor = afterSeq;

      while (!signal.aborted) {
        const after = cursor;
        const next = log.filter((event) => event.seq > after);

        for (const event of next) {
          cursor = event.seq;
          followedCount += 1;
          yield event;
        }

        await waitForAppend(waiters, signal);
      }
    },
    readFollowedCount: () => followedCount,
    readHeadSeq: () => Promise.resolve(log.at(-1)?.seq ?? 0),
    append(event) {
      const envelope: EventEnvelope = {
        ...event,
        seq: log.length + 1,
        atMs: 1000 + log.length,
        actorID: 'you',
        shortID: null,
        references: [],
        origin: 'native',
        payload: { kind: 'present' },
      };

      log.push(envelope);

      for (const wake of waiters) {
        wake();
      }

      return envelope;
    },
  };
}

function waitForAppend(waiters: Set<() => void>, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => {
    const wake = () => {
      waiters.delete(wake);
      signal.removeEventListener('abort', wake);

      resolve();
    };

    waiters.add(wake);
    signal.addEventListener('abort', wake, { once: true });
  });
}
