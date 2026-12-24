import type { ServiceContext, SubjectRef, WiredTx } from '@heynixie/kernel';
import type { PricedRequest } from '../../types.ts';
import type { BuiltLoop } from '../build-loop-feature.ts';
import type { HookTransactions, OpenedTranscript } from '../types.ts';
import type { AgentModels, LoopServiceOptions } from './types.ts';

// The request that a body belongs to, as its copy names it.
interface SentRequestFacts {
  readonly feature: string;
  readonly threadID: string;
  readonly requestID: string;
  readonly sources: readonly SubjectRef[];
}

export interface AgentHooks {
  // Neither ever throws: a hook that does loses its own writes, and the record is kept.
  readonly tellPriced: (wired: WiredTx, end: PricedRequest) => Promise<void>;
  readonly tellOpened: (wired: WiredTx, opened: OpenedTranscript) => Promise<void>;

  // Shows the distribution the body before it leaves, and returns what to send in its place. null when
  // the distribution takes no copies.
  readonly tellSent:
    | ((facts: SentRequestFacts, url: string, init: RequestInit) => Promise<RequestInit>)
    | null;
}

interface HookOptions extends Pick<AgentModels<unknown>, 'onRequestPriced' | 'onRequestSent'> {
  readonly onTranscriptOpened?: LoopServiceOptions<unknown>['onTranscriptOpened'] | undefined;
}

// The distribution's hooks, each so guarded that it can't stop the work it hears of.
export function createHooks(
  options: HookOptions,
  loop: Pick<BuiltLoop, 'runHook'>,
  context: Pick<ServiceContext, 'read' | 'write' | 'log'>,
): AgentHooks {
  const onRequestPriced = options.onRequestPriced;
  const onRequestSent = options.onRequestSent;
  const onTranscriptOpened = options.onTranscriptOpened;

  const transactions: HookTransactions = {
    read: (work) => context.read((tx) => work(tx.wired)),
    write: (work) => context.write((tx) => work(tx.wired)),
  };

  const noteFailure = (hook: string, threadID: string | null, error: string): void => {
    context.log('agent.hook_failed', { hook, threadID, error }, 'warn');
  };

  return {
    tellPriced: async (wired, end) => {
      if (onRequestPriced === undefined) {
        return;
      }

      const failure = await loop.runHook(wired, (inner) => onRequestPriced(inner, end));

      if (failure !== null) {
        noteFailure('onRequestPriced', end.threadID, failure);
      }
    },
    tellOpened: async (wired, opened) => {
      if (onTranscriptOpened === undefined) {
        return;
      }

      const failure = await loop.runHook(wired, (inner) => onTranscriptOpened(inner, opened));

      if (failure !== null) {
        noteFailure('onTranscriptOpened', opened.threadID, failure);
      }
    },
    tellSent:
      onRequestSent === undefined
        ? null
        : async (facts, url, init) => {
            // A body can be read once, so the bytes that were read are the ones that leave.
            const read = await new Response(init.body ?? null).arrayBuffer();

            const body = new Uint8Array(read);

            try {
              await onRequestSent({ ...facts, url, body }, transactions);
            } catch (error) {
              const reason = error instanceof Error ? error.message : String(error);

              noteFailure('onRequestSent', facts.threadID, reason);
            }

            return { ...init, body };
          },
  };
}
