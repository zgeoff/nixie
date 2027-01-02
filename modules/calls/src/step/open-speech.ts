import type { ToolSurface } from '@heynixie/agent';
import { toErrorFields } from '@heynixie/logger';
import { CONTEXT_LINES, REOPEN_EVERY_MS } from '../constants.ts';
import { readSpeech } from '../state/read-speech.ts';
import type { CallParts, CallRow, SpeechAccount, SpeechSession } from '../types.ts';
import { isRuledOut } from './is-ruled-out.ts';
import { pickContext } from './pick-context.ts';
import { readCallLines } from './read-call-lines.ts';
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
      readonly accepted: SpeechAccount['accepted'];

      // What was said and done so far, for the session to be told first.
      readonly context: string | null;
    }

  // The key is gone, the service takes no request with it, or a rule denies the service. Nothing is
  // gained by another try.
  | { readonly kind: 'no-key' }
  | { readonly kind: 'key-refused' }
  | { readonly kind: 'ruled-out' }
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
  const read = await step.commit(async (tx) => {
    const tools = await options.tools.readTools({ wired: tx.wired, canLoad: true, carried: [] });

    return {
      account: await readSpeech(tx, parts, call),
      instructions: await parts.options.renderInstructions(
        tx.wired,
        step.capability.actor.id,
        tools.loaded,
      ),
      opening: await parts.options.readOpening(tx.wired, {
        parentThreadID: call.parent_thread_id,
        actorID: step.capability.actor.id,
        limit: CONTEXT_LINES,
        tools: tools.loaded,
      }),
      tools: tools.loaded,
    };
  });

  const account = read.account;

  if (account === null) {
    return { kind: 'no-key' };
  }

  const lines = await readCallLines(parts, step);

  const context = pickContext(lines, read.opening.chat, parts.options.ownerName);

  const instructions =
    read.opening.addedInstructions === null
      ? read.instructions
      : `${read.instructions}\n\n${read.opening.addedInstructions}`;

  try {
    const opened = await account.open(
      {
        model: call.model,
        instructions,
        voice: call.voice,
        tools: read.tools,
        signal: options.signal,
      },
      {
        connect: step.network.connect,
        fetch: step.network.fetch,
      },
    );

    if (opened.kind === 'key-refused') {
      await step.commit((tx) => account.refused(tx.wired));

      return opened;
    }

    return {
      kind: 'opened',
      session: opened.session,
      accepted: account.accepted,
      context,
      given: {
        items: [],
      },
    };
  } catch (error) {
    parts.log('calls.speech_open_failed', { callID: call.call_id, ...toErrorFields(error) });

    return isRuledOut(error) ? { kind: 'ruled-out' } : null;
  }
}
