import { match } from 'ts-pattern';
import type { FailureKind, ModelEvent, ModelUsage } from '../../types.ts';
import { collectAnswerText } from '../turn/collect-answer-text.ts';
import type { AskCut } from './create-live-ask.ts';
import type { AskOutcome } from './types.ts';

// The last event of an ask's stream, or null for one that ended with none.
export type LastEvent = Extract<ModelEvent, { kind: 'answer' | 'failed' }> | null;

type DroppedOutcome = Exclude<AskOutcome, 'answered' | 'interrupted'>;

export type PickedAskEnd = {
  readonly error: FailureKind | null;
  readonly usage: ModelUsage | null;
  readonly isFree: boolean;
} & (
  | { readonly outcome: 'answered'; readonly text: string }
  | { readonly outcome: DroppedOutcome; readonly text: null }
);

// What an ask came to. cut: what ended it before its model did, or null.
export function pickAskEnd(
  last: LastEvent,
  cut: AskCut | null,
  hasSecret: (text: string) => boolean,
): PickedAskEnd {
  const used = {
    usage: last?.usage ?? null,
    isFree: last?.kind === 'failed' && last.isFree === true,
    text: null,
  };

  if (cut !== null) {
    return {
      ...used,
      outcome: cut === 'silent' ? 'failed' : cut,
      error: cut === 'silent' ? 'server_error' : null,
    };
  }

  if (last?.kind !== 'answer') {
    return { ...used, outcome: 'failed', error: last?.error ?? 'unknown' };
  }

  const text = collectAnswerText(last.message).trim();
  const answer = { ...used, error: null };

  const dropped = match(last.stop)
    .returnType<DroppedOutcome | null>()
    .with('output_cap', () => 'cut-short')
    .with('tool_uses', 'refusal', () => 'failed')
    .with('end', () => {
      if (text === '') {
        return 'failed';
      }

      return hasSecret(text) ? 'secret' : null;
    })
    .exhaustive();

  return dropped === null
    ? { ...answer, outcome: 'answered', text }
    : { ...answer, outcome: dropped, error: dropped === 'failed' ? 'unknown' : null };
}
