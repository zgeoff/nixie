import { SendRefusedError, field, refuse } from '@heynixie/kernel';
import type { ReadTx, WriteTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { writeBrowserOff } from '../browsers/write-browser-off.ts';
import { postWebPush } from '../push/post-web-push.ts';
import { readNextPush } from '../push/read-next-push.ts';
import { writePushEnd } from '../push/write-push-end.ts';
import type { PushEnded } from '../push/write-push-end.ts';
import { readBrowser } from '../state/read-browser.ts';
import { readNotice } from '../state/read-notice.ts';
import { readRegistration } from '../state/read-registration.ts';
import type { NotificationsKit, NotificationsOptions, NotificationsScope } from '../types.ts';

const pushInput = z.strictObject({
  noticeID: field.id('notifications.notice'),
  browserID: field.id('notifications.browser'),
});

const pushRefusal = z.object({ code: z.literal('off') });

const pushIntent = z.object({
  noticeID: z.string(),
  browserID: z.string(),
  kind: z.enum(['count', 'ring', 'message']),

  // When a ring ends, or null for a count or a message.
  endsAtMs: z.int().nullable(),
});

type Sent =
  | { readonly kind: 'sent'; readonly toldCount: number | null }
  | { readonly kind: 'gone'; readonly registrations: number }
  | { readonly kind: 'off' | 'nothing' | 'held' };

const TIME_LIMIT_MS = 15_000;

export function buildPush(kit: NotificationsKit, options: NotificationsOptions) {
  return kit.operation({
    description: 'Sends one browser a notification.',
    input: pushInput,
    output: z.null(),
    refusal: pushRefusal,
    describeRefusal: () => 'That browser no longer gets notifications.',
    check: async (input, tx) => {
      const intent = await readIntent(tx, input);

      return intent === null ? refuse({ code: 'off' } as const) : undefined;
    },
    impact: async (input, tx) => {
      const origin = await readPushOrigin(tx, input.browserID);

      return {
        changesData: true,
        undoable: false,
        destinations: [],
        widensAccess: false,
        contacts: origin === null ? [] : [origin],
        uses: [],
        price: 0,
      };
    },
    describe: () => ({
      sentence: 'Send one of your browsers a notification',
      fields: [],
      approveLabel: 'Send',
    }),
    apply: async (tx, input) => {
      const intent = await readIntent(tx, input);

      return intent === null ? refuse({ code: 'off' } as const) : tx.send(intent);
    },
    send: {
      intent: pushIntent,

      // A push that may have arrived never buzzes twice.
      retry: { kind: 'never' },

      // A message has one more, because waiting out quiet hours spends one.
      tries: (intent) =>
        match(intent.kind)
          .with('ring', () => 1)
          .with('count', () => 3)
          .with('message', () => 4)
          .exhaustive(),
      whenUnknown: 'fail',
      runsWhileHeld: true,
      timeLimitMs: TIME_LIMIT_MS,
      startBeforeMs: (intent) => intent.endsAtMs,
      attempt: async (intent, context): Promise<Sent> => {
        const next = await context.read((tx) => readNextPush(tx, options, intent));

        // Only a refusal tries again later. Ending the push here would lose the message.
        if (next.kind === 'quiet') {
          throw new SendRefusedError('quiet hours hold it', {
            changed: 'nothing',
            canClear: true,
            retryAfterMs: next.waitMs,
          });
        }

        if (next.kind !== 'push') {
          return next;
        }

        const answer = await postWebPush(next.push, {
          fetch: (url, init) => context.network.fetch(url, init),
          sign: (bytes) => kit.uses.pushKeys.sign(next.keyRef, bytes),
          signal: context.signal,
        });

        return answer === 'sent'
          ? { kind: 'sent', toldCount: next.toldCount }
          : { kind: 'gone', registrations: next.registrations };
      },
      record: (tx, intent, outcome) => writeOutcome(tx, options, intent, outcome),
    },
  });
}

type PushIntent = z.infer<typeof pushIntent>;

async function readIntent(
  tx: ReadTx<NotificationsScope>,
  input: z.infer<typeof pushInput>,
): Promise<PushIntent | null> {
  const browser = await readBrowser(tx, 'browser_id', input.browserID);
  const notice = await readNotice(tx, input.noticeID);

  return browser === null || notice === null
    ? null
    : { ...input, kind: notice.kind, endsAtMs: notice.ends_at_ms };
}

async function readPushOrigin(
  tx: ReadTx<NotificationsScope>,
  browserID: string,
): Promise<string | null> {
  const browser = await readBrowser(tx, 'browser_id', browserID);

  const registration = browser === null ? null : await readRegistration(tx, browser);

  return registration?.origin ?? null;
}

// The parts of the kernel's outcome that decide what the notice records.
type PushOutcome =
  | { readonly kind: 'done'; readonly sent: Sent | null }
  | { readonly kind: 'failed'; readonly mayHaveGone?: true }
  | { readonly kind: 'abandoned' };

async function writeOutcome(
  tx: WriteTx<NotificationsScope>,
  options: NotificationsOptions,
  intent: PushIntent,
  outcome: PushOutcome,
): Promise<void> {
  const notice = await readNotice(tx, intent.noticeID);

  const noticeCount = notice?.kind === 'count' ? notice.count : null;

  await writePushEnd(tx, options, {
    noticeID: intent.noticeID,
    browserID: intent.browserID,
    ...toPushEnd(outcome, noticeCount),
  });

  if (outcome.kind === 'done' && outcome.sent?.kind === 'gone') {
    const browser = await readBrowser(tx, 'browser_id', intent.browserID);

    // One that registered again since the attempt began has a registration that works.
    if (browser !== null && browser.registrations === outcome.sent.registrations) {
      await writeBrowserOff(tx, browser.browser_id, 'gone');
    }
  }
}

function toPushEnd(
  outcome: PushOutcome,
  noticeCount: number | null,
): Pick<PushEnded, 'outcome' | 'toldCount'> {
  return (
    match(outcome)
      .returnType<Pick<PushEnded, 'outcome' | 'toldCount'>>()
      .with({ kind: 'done' }, (done) =>
        done.sent?.kind === 'sent'
          ? { outcome: 'sent', toldCount: done.sent.toldCount }
          : { outcome: done.sent?.kind ?? 'failed', toldCount: null },
      )

      // One that may have arrived counts as told, so the next change replaces what your phone may show.
      .with({ kind: 'failed' }, (failed) => ({
        outcome: 'failed',
        toldCount: failed.mayHaveGone === true ? noticeCount : null,
      }))
      .with({ kind: 'abandoned' }, () => ({ outcome: 'refused', toldCount: null }))
      .exhaustive()
  );
}
