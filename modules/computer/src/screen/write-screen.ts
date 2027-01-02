import type { Front } from '@heynixie/computer-wire';
import type { WriteTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { ActIntent } from '../act/act-intent.ts';
import { COMPUTER_KINDS, VIEW_SUBJECT_TYPE } from '../constants.ts';
import type { FrontWindow, ViewPayload } from '../state/view-payload.ts';
import type { ComputerScope } from '../types.ts';
import type { ScreenPlan, ScreenRead } from './run-screen-ask.ts';
import type { ScreenView } from './screen-view.ts';

export interface ScreenWrite {
  readonly by: ActIntent;
  readonly value: ScreenRead;
}

// Saves what the screen showed as a view, and answers with it.
export async function writeScreen(
  tx: WriteTx<ComputerScope>,
  plan: Pick<ScreenPlan, 'files' | 'isWatched'>,
  write: ScreenWrite,
): Promise<ScreenView> {
  const read = write.value;
  const front = read.front;
  const payload: ViewPayload = { kind: 'screen', front: toFrontWindow(front) };
  const view = tx.newSubject(VIEW_SUBJECT_TYPE);

  await tx.append({
    kind: COMPUTER_KINDS.viewed,
    subject: view,
    clear: {
      action: write.by.actionID,
      kind: 'screen',
      guest: read.guest,
      tab: front.kind === 'browser' ? front.tab : null,
      page: front.kind === 'browser' ? front.page : null,
      text: null,
      picture: read.picture?.staged ?? null,
    },
    payload,
  });

  if (read.picture !== null) {
    await plan.files.save(tx.wired, read.picture, { madeWith: view, isListed: false });
  }

  return {
    viewID: view.id,
    front: {
      window: front.kind,
      ...(front.kind === 'browser' ? { tabID: front.tab, address: front.address } : {}),
      ...(front.kind === 'terminal' ? {} : { title: front.title }),
    },
    isWatched: plan.isWatched(),
    ...(read.picture === null ? {} : { picture: read.picture.staged }),
  };
}

function toFrontWindow(front: Front): FrontWindow {
  return match(front)
    .with({ kind: 'browser' }, (browser) => ({ ...browser, pageTop: browser.pageTop ?? null }))
    .with({ kind: 'terminal' }, (terminal) => terminal)
    .with({ kind: 'other' }, (other) => ({
      kind: other.kind,
      window: other.window,
      title: other.title,
      isBrowser: other.isBrowser ?? false,
    }))
    .exhaustive();
}
