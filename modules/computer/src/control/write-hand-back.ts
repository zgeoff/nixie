import type { GuestReply } from '@heynixie/computer-wire';
import type { WriteTx } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import { COMPUTER_KINDS, DESKTOP_SUBJECT_TYPE, TAKEN_OVER } from '../constants.ts';
import { findSiteHost } from '../page/find-site-host.ts';
import { readControl } from '../state/read-control.ts';
import type { ComputerOptions, ComputerScope } from '../types.ts';
import type { ControlPlan } from './build-take-over.ts';
import { writeHolder } from './create-live-desk.ts';
import { describeHandBack, getFrontAddress } from './describe-hand-back.ts';
import { tellThread, toSentenceStart } from './tell-thread.ts';

export interface HandBackPlan extends ControlPlan {
  readonly isSiteDenied: ComputerOptions['isSiteDenied'];
}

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
  plan: HandBackPlan,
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
    copies: [{ type: THREAD_SUBJECT_TYPE, id: threadID }],
    clear: { how: handBack.how },
    payload: { tabs: read?.tabs ?? [], origins: read?.origins ?? [] },
  });

  await tx.release(desktop, TAKEN_OVER);

  await tellThread(plan, threadID, async (told) => {
    const deniedHosts = await readDeniedHosts(tx, plan, told, read);

    return plan.deliver(tx.wired, told, 'handedBack', {
      key: `handed-back/${ended.eventID}`,
      value: {
        ownerName: toSentenceStart(plan.ownerName),
        how: handBack.how,
        seconds: Math.round((tx.nowMs - (control.held_since_ms ?? tx.nowMs)) / 1000),
        ...describeHandBack(read, deniedHosts),
      },
      copies: [],
      wake: true,
    });
  });

  tx.afterCommit(() => {
    plan.live.handedBackAtMs = tx.nowMs;

    writeHolder(plan.live, null, tx.nowMs);
  });

  return true;
}

// The hosts of the take-over that a rule denies. Whoever ended it, the assistant is the one who reads
// of them.
async function readDeniedHosts(
  tx: WriteTx<ComputerScope>,
  plan: HandBackPlan,
  threadID: string,
  read: HandBackRead | null,
): Promise<ReadonlySet<string>> {
  const denied = new Set<string>();

  for (const host of read === null ? [] : collectShownHosts(read)) {
    const isDenied = await plan.isSiteDenied(tx.wired, { host, threadID, atMs: tx.nowMs });

    if (isDenied) {
      denied.add(host);
    }
  }

  return denied;
}

function collectShownHosts(read: HandBackRead): readonly string[] {
  const addresses = [
    ...read.origins,
    ...read.tabs.map((tab) => tab.origin ?? ''),
    getFrontAddress(read),
    ...read.frames,
  ];

  const hosts = addresses.map((address) => findSiteHost(address)).filter((host) => host !== null);

  return [...new Set(hosts)];
}
