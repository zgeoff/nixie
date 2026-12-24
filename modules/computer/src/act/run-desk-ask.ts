import type { GuestAsk, GuestReply } from '@heynixie/computer-wire';
import type { AttemptContext } from '@heynixie/kernel';
import { openDesktop } from '../session/open-desktop.ts';
import type { DesktopPlan } from '../session/open-desktop.ts';
import type { ComputerScope } from '../types.ts';
import { toActRefused } from './to-act-refused.ts';
import type { ActRefused } from './types.ts';

export interface DeskAsk<Kind extends GuestReply['kind']> {
  readonly ask: GuestAsk;

  // own: with the attempt's own right to contact any site. last: with that of the last act that had it.
  readonly opens: 'last' | 'own';
  readonly answers: Kind;
}

export interface DeskReply<Kind extends GuestReply['kind']> {
  readonly kind: 'answered';
  readonly reply: Extract<GuestReply, { kind: Kind }>;
  readonly isNewDisk: boolean;
}

// Opens the desktop, asks its guest for one thing, and closes it again.
export async function runDeskAsk<Kind extends GuestReply['kind']>(
  plan: DesktopPlan,
  context: AttemptContext<ComputerScope>,
  asked: DeskAsk<Kind>,
): Promise<ActRefused | DeskReply<Kind>> {
  await using desktop = await openDesktop(plan, context, asked.opens);

  const reply = await desktop.guest.ask(asked.ask, { signal: context.signal });

  if (reply.kind === 'stopped') {
    return toActRefused(reply);
  }

  if (!isReplyOf(reply, asked.answers)) {
    throw new Error(`the desktop answered ${asked.ask.kind} with ${reply.kind}`);
  }

  return { kind: 'answered', reply, isNewDisk: desktop.guest.isNewDisk };
}

function isReplyOf<Kind extends GuestReply['kind']>(
  reply: GuestReply,
  kind: Kind,
): reply is Extract<GuestReply, { kind: Kind }> {
  return reply.kind === kind;
}
