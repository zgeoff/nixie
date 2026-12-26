import type { ActionResult } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { formatHeldBack } from '../../words/render/format-held-back.ts';
import { toSentenceStart } from '../../words/render/to-sentence-start.ts';

type SentOutcome = Extract<ActionResult, { readonly kind: 'sent' }>['outcome'];

type AbandonedBy = Extract<SentOutcome, { readonly kind: 'abandoned' }>['by'];

// Why nixie gave up a send that never went out, as the thread that asked for it reads it.
export function pickAbandonedText(by: AbandonedBy, ownerName: string): string {
  return match(by)
    .with(
      'owner',
      () => `${toSentenceStart(ownerName)} dropped this call, so nixie didn't send it.`,
    )
    .with('ruling', () => `${formatHeldBack(ownerName)}.`)
    .with('stop', () => "The work this call belonged to stopped, so nixie didn't send it.")
    .with('forget', () => "Something this call was about was forgotten, so nixie didn't send it.")
    .exhaustive();
}
