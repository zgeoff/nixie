import type { GuestAsk } from '@heynixie/computer-wire';
import type { Files } from '@heynixie/files';
import { done, refuse } from '@heynixie/kernel';
import type { AttemptContext, Operation, WriteTx } from '@heynixie/kernel';
import type { z } from 'zod';
import { ACT_LIMIT_MS, COMPUTER_KINDS, DESKTOP_SUBJECT_TYPE, PAST_LIMIT_MS } from '../constants.ts';
import { openDesktop } from '../session/open-desktop.ts';
import type { DesktopPlan } from '../session/open-desktop.ts';
import type { SavedPage } from '../state/read-view.ts';
import type { ComputerScope } from '../types.ts';
import type { ActIntent } from './act-intent.ts';
import type { ActRefusal } from './act-refusal.ts';
import type { PageView } from './page-view.ts';
import { runPageAsk } from './run-page-ask.ts';
import type { PageAskPlan } from './run-page-ask.ts';
import { toActRefused } from './to-act-refused.ts';
import type { ActRefused, PageSent } from './types.ts';
import { writePage } from './write-page.ts';

export interface ActPlan extends PageAskPlan {
  readonly desktop: DesktopPlan;
  readonly files: Files;
}

export interface AskedPage {
  readonly ask: GuestAsk;

  // The view that the act was decided on, whose tab must still belong to the guest that opened it.
  readonly view: SavedPage | null;

  readonly saved?: never;

  // One control to picture first. Its picture is the one that the answer shows.
  readonly picture?: GuestAsk;
}

// Another part of a view that is saved already, which needs no desktop.
export interface AskedSaved {
  readonly saved: PageView;
}

export interface PageSend<Intent> {
  readonly intent: z.ZodType<Intent>;

  // own: the act may contact any site. last: it goes through the last act that did.
  readonly opens: 'last' | 'own';

  // Reads what to ask of the browser, or why not to.
  readonly readAsk: (
    context: AttemptContext<ComputerScope>,
    intent: Intent,
  ) => Promise<ActRefused | AskedPage | AskedSaved>;
  readonly as?: (intent: Intent) => 'controls' | 'text';
  readonly showsPicture?: true;
}

const DESKTOP_LANE = 'desktop';

// Every act of the desktop goes through one lane, so one runs at a time, and nothing repeats one.
export const deskSend = {
  retry: { kind: 'never' },
  whenUnknown: 'fail',
  timeLimitMs: ACT_LIMIT_MS,
  waitMs: ACT_LIMIT_MS + PAST_LIMIT_MS,
  lane: (intent: Pick<ActIntent, 'desktopID'>) => ({
    name:
      intent.desktopID === null
        ? DESKTOP_LANE
        : { type: DESKTOP_SUBJECT_TYPE, id: intent.desktopID },
    atOnce: 1,
  }),
} as const;

type BuiltSend<Intent> = NonNullable<
  Operation<ComputerScope, unknown, PageView, ActRefusal, undefined, Intent, PageSent>['send']
>;

// The send of an act that answers with the page that follows it.
export function buildPageSend<Intent extends ActIntent>(
  plan: ActPlan,
  send: PageSend<Intent>,
): BuiltSend<Intent> {
  return {
    ...deskSend,
    intent: send.intent,
    attempt: async (intent, context) => {
      const asked = await send.readAsk(context, intent);

      if ('kind' in asked) {
        return asked;
      }

      if (asked.saved !== undefined) {
        return { kind: 'saved', view: asked.saved };
      }

      await using desktop = await openDesktop(plan.desktop, context, send.opens);

      if (asked.view !== null && asked.view.guest !== desktop.guest.guest) {
        return toActRefused({ reason: 'gone', mayHaveActed: false });
      }

      // Awaited here, because the desktop closes as this returns.
      return await runPageAsk(plan, context, {
        desktop,
        isOwn: send.opens === 'own',
        ask: asked.ask,
        ...(asked.picture === undefined ? {} : { picture: asked.picture }),
      });
    },
    record: async (tx, intent, outcome) => {
      if (outcome.kind !== 'done' || outcome.sent === null) {
        return;
      }

      const sent = outcome.sent;

      if (sent.kind === 'saved') {
        return done(sent.view);
      }

      const write = {
        by: intent,
        as: send.as?.(intent) ?? 'controls',
        showsPicture: send.showsPicture === true,
      } as const;

      if (sent.kind === 'page') {
        const view = await writePage(tx, plan.files, { ...write, read: sent });

        if (sent.saved !== undefined) {
          await writeFilesChanged(tx);
        }

        return done(view);
      }

      const view =
        sent.page === null ? null : await writePage(tx, plan.files, { ...write, read: sent.page });

      return refuse({
        kind: sent.reason,
        message: sent.message,
        ...(view === null ? {} : { view }),
      });
    },
  };
}

// A command that was approved before this is asked for again.
export async function writeFilesChanged(tx: WriteTx<ComputerScope>): Promise<void> {
  const control = await tx.db
    .selectFrom('computer_control')
    .select('desktop_id')
    .executeTakeFirstOrThrow();

  await tx.append({
    kind: COMPUTER_KINDS.filesChanged,
    subject: { type: DESKTOP_SUBJECT_TYPE, id: control.desktop_id },
  });
}
