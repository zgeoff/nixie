import { toSentenceStart } from '@heynixie/agent';
import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { ACCOUNT_SUBJECT_TYPE, FAILING_REASONS, PERMISSIONS } from '../constants.ts';
import type { GoogleOptions } from '../types.ts';
import { formatLength } from '../words/format-length.ts';
import { renderBreak } from './render-break.ts';
import { renderHeldTools } from './render-held-tools.ts';

const newsValue = z.object({
  event: z.enum([
    'broke',
    'still-broken',
    'works-again',
    'ends-soon',
    'turned-off',
    'turned-on',
    'forgotten',
  ]),

  // null, as the address is, once you forgot the account
  accountID: field.id(ACCOUNT_SUBJECT_TYPE).nullable(),
  state: z.enum(['working', 'failing', 'ended']),
  why: z.enum(FAILING_REASONS).nullable(),
  brokenSinceMs: field.time().nullable(),
  lastWorkedAtMs: field.time().nullable(),
  endsAtMs: field.time().nullable(),
  permissions: z.array(z.enum(PERMISSIONS)),
  failedCalls: z.int(),
  missedRuns: z.int(),
  address: field.outsideText().nullable(),
});

export type AccountNews = z.input<typeof newsValue>;

// Tells the assistant that an account broke, works again, ends soon, or that you turned it off or on or
// removed it. The address comes last, because it is outside text.
export function makeAccountNews(options: Pick<GoogleOptions, 'breakNoticeMs' | 'ownerName'>) {
  const ownerName = options.ownerName;
  const owner = toSentenceStart(ownerName);
  const signIn = `${owner} can sign in to it again on the Google page, at /google.`;

  return threads.messages.type({
    isForThread: true,
    pickShownAs: () => 'events',
    value: newsValue,
    formatWords: (shown) => {
      const held = renderHeldTools(shown.permissions);
      const times = { since: shown.brokenSinceMs, lastWorked: shown.lastWorkedAtMs };

      // A failing account still serves its calls, so its tools go on.
      const stopped = shown.state === 'ended' ? `${held} ${signIn}` : signIn;

      const words = match(shown.event)
        .with(
          'broke',
          () => `A Google account stopped working. ${renderBreak(shown, times)} ${stopped}`,
        )
        .with(
          'still-broken',
          () =>
            `A Google account still doesn't work after ${formatLength(options.breakNoticeMs)}. ${renderBreak(shown, times)} ${stopped} Tell ${ownerName} about it once.`,
        )
        .with('works-again', () => renderRecovery(shown.failedCalls, shown.missedRuns))
        .with(
          'ends-soon',
          () =>
            `The sign-in of a Google account ends at ${String(shown.endsAtMs)}. It works until then. ${signIn}`,
        )
        .with('turned-off', () => `${owner} turned a Google account off. ${held}`)
        .with('turned-on', () => `${owner} turned a Google account on again.`)
        .with('forgotten', () => `${owner} removed a Google account from nixie.`)
        .exhaustive();

      return shown.address === null ? words : `${words} The account: ${shown.address}`;
    },
  });
}

function renderRecovery(failedCalls: string | number, missedRuns: string | number): string {
  const missed =
    String(missedRuns) === '0' ? '' : ` and ${renderCount(missedRuns, 'task run')} went without it`;

  return `A Google account works again. While it didn't, ${renderCount(failedCalls, 'call')} failed${missed}.`;
}

function renderCount(count: string | number, noun: string): string {
  return String(count) === '1' ? `1 ${noun}` : `${String(count)} ${noun}s`;
}
