import type { WriteTx } from '@heynixie/kernel';
import { COMPUTER_KINDS, VIEW_SUBJECT_TYPE } from '../constants.ts';
import type { ViewPayload } from '../state/view-payload.ts';
import type { ComputerScope } from '../types.ts';
import type { ScreenPlan, ScreenRead } from './run-screen-ask.ts';
import type { ScreenView } from './screen-view.ts';

// Saves what the screen showed as a view, and answers with it.
export async function writeScreen(
  tx: WriteTx<ComputerScope>,
  plan: Pick<ScreenPlan, 'files' | 'isWatched'>,
  read: ScreenRead,
): Promise<ScreenView> {
  const front = read.front;
  const payload: ViewPayload = { kind: 'screen', front };
  const view = tx.newSubject(VIEW_SUBJECT_TYPE);

  await tx.append({
    kind: COMPUTER_KINDS.viewed,
    subject: view,
    copies: [],
    clear: {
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
    await plan.files.save(tx.wired, read.picture, { copies: [view], isListed: false });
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
