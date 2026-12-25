import type { Front, GuestAsk, GuestReply } from '@heynixie/computer-wire';
import type { Files, StagedFile } from '@heynixie/files';
import type { AttemptContext } from '@heynixie/kernel';
import type { Acted } from '../act/build-act-operation.ts';
import { findHeld } from '../act/find-held.ts';
import { toActRefused } from '../act/to-act-refused.ts';
import type { ActRefused } from '../act/types.ts';
import { findSiteHost } from '../page/find-site-host.ts';
import { toSiteDenied } from '../page/run-page-ask.ts';
import { stagePicture } from '../page/stage-page.ts';
import { openDesktop } from '../session/open-desktop.ts';
import type { DesktopPlan } from '../session/open-desktop.ts';
import type { SavedScreen } from '../state/read-view.ts';
import type { ComputerScope } from '../types.ts';

export interface ScreenPlan {
  readonly files: Files;
  readonly desktop: DesktopPlan;
  readonly ownerName: string;

  // Whether somebody has the live view open.
  readonly isWatched: () => boolean;
}

export interface ScreenRead {
  readonly guest: string;
  readonly front: Front;
  readonly picture: StagedFile | null;
}

type Expected = Extract<GuestAsk, { kind: 'screen-click' }>['expect'];

export interface ScreenAsk {
  // Null for a look at whatever is in front.
  readonly view: SavedScreen | null;
  readonly buildAsk: (expect: Expected) => GuestAsk;
}

// Asks for one thing on the whole screen, and reads what is in front after. A picture of a denied
// site never leaves the attempt.
export async function runScreenAsk(
  plan: ScreenPlan,
  context: AttemptContext<ComputerScope>,
  asked: ScreenAsk,
): Promise<ActRefused | Acted<ScreenRead>> {
  const checks = plan.desktop.pageChecks;
  const wants = asked.view === null ? 'picture' : 'act';
  const held = findHeld(checks, null, wants);

  if (held !== null) {
    return held;
  }

  await using desktop = await openDesktop(plan.desktop, context, 'last');

  const guest = desktop.guest;

  // A new guest shows another screen, whatever its windows are called.
  if (asked.view !== null && asked.view.guest !== guest.guest) {
    return toActRefused({ reason: 'moved', mayHaveActed: false });
  }

  const ask =
    asked.view === null
      ? { kind: 'screen' as const }
      : asked.buildAsk(toExpected(asked.view.front));

  const reply = await guest.ask(ask, { signal: context.signal });

  if (reply.kind === 'stopped') {
    return toActRefused(reply);
  }

  if (reply.kind !== 'screen') {
    throw new Error(`the desktop answered ${ask.kind} with ${reply.kind}`);
  }

  const denied = await readFrontDenied(context, reply.front);

  if (denied !== null) {
    return denied;
  }

  // A password may have come on the screen since.
  const isShown = findHeld(checks, null, 'picture') === null;

  return {
    kind: 'acted',
    value: {
      guest: guest.guest,
      front: reply.front,
      picture: isShown ? await stageScreen(plan, context, reply) : null,
    },
  };
}

function toExpected(front: SavedScreen['front']): Expected {
  if (front.kind === 'browser') {
    return { kind: 'browser', tab: front.tab, page: front.page, address: front.address };
  }

  return front.kind === 'other' ? { kind: 'other', window: front.window } : front;
}

async function readFrontDenied(
  context: AttemptContext<ComputerScope>,
  front: Front,
): Promise<ActRefused | null> {
  // a popup is no tab, and its window names the address of its page
  const address = front.kind === 'terminal' ? undefined : front.address;

  if (address === undefined || findSiteHost(address) === null) {
    return null;
  }

  const ruling = await context.checkDestination(address);

  return ruling.kind === 'deny' ? toSiteDenied(ruling.reason) : null;
}

function stageScreen(
  plan: ScreenPlan,
  context: AttemptContext<ComputerScope>,
  reply: Extract<GuestReply, { kind: 'screen' }>,
): Promise<StagedFile | null> {
  return reply.picture === null
    ? Promise.resolve(null)
    : stagePicture(plan.files, context, reply.picture.base64);
}
