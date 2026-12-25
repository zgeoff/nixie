import type { ToolSurface } from '@heynixie/agent';
import { toErrorFields } from '@heynixie/logger';
import { REOPEN_EVERY_MS } from '../constants.ts';
import { readKey } from '../state/read-key.ts';
import type { CallParts, CallRow, SpeechSession } from '../types.ts';
import { readContext } from './read-context.ts';
import type { CallStep, Given } from './types.ts';

interface OpenOptions {
  readonly tools: ToolSurface;

  // No try starts after it.
  readonly untilMs: number;
  readonly signal: AbortSignal;
}

export type SpeechOpened =
  | {
      readonly kind: 'opened';
      readonly session: SpeechSession;
      readonly given: Given;

      // What was said so far, for the session to be told first.
      readonly context: string | null;
    }

  // The key is gone, or the service takes no request with it, so nothing is gained by another try.
  | { readonly kind: 'no-key' }
  | { readonly kind: 'key-refused' }
  | { readonly kind: 'gave-up' };

// Opens a speech session, and tries again every 2 seconds until the time is up.
export async function openSpeech(
  parts: CallParts,
  step: CallStep,
  call: CallRow,
  options: OpenOptions,
): Promise<SpeechOpened> {
  while (!options.signal.aborted) {
    const opened = await tryOpenSpeech(parts, step, call, options);

    if (opened !== null) {
      return opened;
    }

    if (parts.options.clock.now() + REOPEN_EVERY_MS >= options.untilMs) {
      break;
    }

    await parts.options.clock.sleep(REOPEN_EVERY_MS, options.signal);
  }

  return { kind: 'gave-up' };
}

async function tryOpenSpeech(
  parts: CallParts,
  step: CallStep,
  call: CallRow,
  options: OpenOptions,
): Promise<SpeechOpened | null> {
  const read = await step.commit(async (tx) => ({
    key: await readKey(tx),
    instructions: await parts.options.renderInstructions(tx.wired),
    tools: await options.tools.readTools({ wired: tx.wired, canLoad: false, carried: [] }),
    context: await readContext(tx, parts, call.thread_id),
    forgetSeq: await tx.readLastForgetSeq(),
  }));

  if (read.key === null) {
    return { kind: 'no-key' };
  }

  try {
    const opened = await parts.options.speech.open(
      {
        model: call.model,
        instructions: read.instructions,
        voice: call.voice,
        tools: read.tools.loaded,
        signal: options.signal,
      },
      {
        connect: step.network.connect,
        fetch: step.network.fetch,
        secret: parts.keys.seal(read.key.ref),
      },
    );

    if (opened.kind === 'key-refused') {
      return opened;
    }

    return {
      kind: 'opened',
      session: opened.session,
      context: read.context.text,
      given: {
        messageIDs: new Set(read.context.messageIDs),
        sources: [],
        items: [],
        isUntraced: false,
        forgetSeq: read.forgetSeq,
      },
    };
  } catch (error) {
    parts.log('calls.speech_open_failed', { callID: call.call_id, ...toErrorFields(error) });

    return null;
  }
}
