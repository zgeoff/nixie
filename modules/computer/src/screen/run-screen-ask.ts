import type { Front, GuestAsk, GuestReply } from '@heynixie/computer-wire';
import type { Files, StagedFile } from '@heynixie/files';
import type { AttemptContext } from '@heynixie/kernel';
import type { Acted } from '../act/build-act-operation.ts';
import { findHeld } from '../act/find-held.ts';
import { buildRefused } from '../act/refuse-act.ts';
import { toActRefused } from '../act/to-act-refused.ts';
import type { ActRefused } from '../act/types.ts';
import { findSiteHost } from '../page/find-site-host.ts';
import { readDenied, toSiteDenied } from '../page/judge-page.ts';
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

  const denied = await readScreenDenied(context, reply);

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

type ScreenReply = Extract<GuestReply, { kind: 'screen' }>;

async function readScreenDenied(
  context: AttemptContext<ComputerScope>,
  reply: ScreenReply,
): Promise<ActRefused | null> {
  const front = reply.front;

  // a popup is no tab, and its window names the address of its page
  const address = front.kind === 'terminal' ? '' : (front.address ?? '');

  const reason = await readDenied(context, address);

  if (reason !== null) {
    return toSiteDenied(reason);
  }

  // a frame, a page behind the window in front and the title of a tab show in the picture too
  for (const origin of reply.shown) {
    const shown =
      findSiteHost(origin) === findSiteHost(address) ? null : await readDenied(context, origin);

    if (shown !== null) {
      return buildRefused(
        'site-denied',
        `The screen shows a page or a tab of a site that a rule denies, so nothing of it was returned: ${shown}`,
      );
    }
  }

  return null;
}

function stageScreen(
  plan: ScreenPlan,
  context: AttemptContext<ComputerScope>,
  reply: ScreenReply,
): Promise<StagedFile | null> {
  return reply.picture === null
    ? Promise.resolve(null)
    : stagePicture(plan.files, context, reply.picture.base64);
}
