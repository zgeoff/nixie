import type { GuestReply } from '@heynixie/computer-wire';
import type { WriteTx } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import { COMPUTER_KINDS, DESKTOP_SUBJECT_TYPE, TAKEN_OVER } from '../constants.ts';
import { readControl } from '../state/read-control.ts';
import type { ComputerScope } from '../types.ts';
import type { ControlPlan } from './build-take-over.ts';
import { writeHolder } from './create-live-desk.ts';
import { describeHandBack } from './describe-hand-back.ts';
import { tellThread, toSentenceStart } from './tell-thread.ts';

// What the guest saw during a take-over, or null when it could not say.
export type HandBackRead = Extract<GuestReply, { kind: 'handed-back' }>;

export interface HandBack {
  // taken-back: the assistant ended it. closed: the page that held it closed. idle: nobody used it.
  // lost: nixie restarted.
  readonly how: 'closed' | 'handed-back' | 'idle' | 'lost' | 'taken-back';
  readonly read: HandBackRead | null;

  // The page whose take-over ends. One that another page began since goes on.
  readonly heldBy: string;
}

// Ends the take-over, whatever the guest could say of it, and tells the thread what is open now.
// False when that page no longer held the desktop.
export async function writeHandBack(
  tx: WriteTx<ComputerScope>,
  plan: ControlPlan,
  handBack: HandBack,
): Promise<boolean> {
  const control = await readControl(tx);

  if (control === null || control.held_by !== handBack.heldBy) {
    return false;
  }

  const read = handBack.read;
  const desktop = { type: DESKTOP_SUBJECT_TYPE, id: control.desktop_id } as const;
  const threadID = control.held_thread ?? plan.threadID;

  const ended = await tx.append({
    kind: COMPUTER_KINDS.handedBack,
    subject: desktop,
    references: [{ role: 'copies', target: { type: THREAD_SUBJECT_TYPE, id: threadID } }],
    clear: { how: handBack.how, lastTab: findLastTab(read) },
    payload: { tabs: read?.tabs ?? [], origins: read?.origins ?? [] },
  });

  await tx.release(desktop, TAKEN_OVER);

  await tellThread(plan, threadID, (told) =>
    plan.deliver(tx.wired, told, 'handedBack', {
      key: `handed-back/${ended.eventID}`,
      value: {
        ownerName: toSentenceStart(plan.ownerName),
        how: handBack.how,
        minutes: Math.round((tx.nowMs - (control.held_since_ms ?? tx.nowMs)) / 60_000),
        ...describeHandBack(read),
      },
      copies: [],
      wake: true,
    }),
  );

  tx.afterCommit(() => {
    writeHolder(plan.live, null, tx.nowMs);
  });

  return true;
}

// The tab with the highest number, because the guest counts them.
function findLastTab(read: HandBackRead | null): string | null {
  const numbers = (read?.tabs ?? []).map((tab) => Number(tab.tab.slice(1)));

  return numbers.length === 0 ? null : `t${String(Math.max(...numbers))}`;
}
