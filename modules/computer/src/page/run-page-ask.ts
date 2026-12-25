import type { GuestAsk, GuestPage, GuestReply } from '@heynixie/computer-wire';
import type { Files } from '@heynixie/files';
import type { AttemptContext } from '@heynixie/kernel';
import { buildRefused } from '../act/refuse-act.ts';
import { toActRefused } from '../act/to-act-refused.ts';
import type { ActRefused } from '../act/types.ts';
import { solveChallenge } from '../challenge/solve-challenge.ts';
import type { ChallengeSolver } from '../challenge/types.ts';
import type { Desktop } from '../session/open-desktop.ts';
import type { ComputerScope } from '../types.ts';
import { findSiteHost } from './find-site-host.ts';
import { stagePage, stagePicture } from './stage-page.ts';
import type { OpenedBy, PageRead } from './types.ts';

export interface PageAskPlan {
  readonly files: Pick<Files, 'stage'>;
  readonly solver: ChallengeSolver | null;
}

export interface PageAsk {
  readonly desktop: Desktop;
  readonly isOwn: boolean;
  readonly ask: GuestAsk;
  readonly picture?: GuestAsk;
}

// Asks the browser for one thing, and reads the page that follows. What a page of a denied site shows
// never leaves the attempt.
export async function runPageAsk(
  plan: PageAskPlan,
  context: AttemptContext<ComputerScope>,
  request: PageAsk,
): Promise<ActRefused | PageRead> {
  const guest = request.desktop.guest;

  const opened: OpenedBy = {
    guest: guest.guest,
    isNewDisk: guest.isNewDisk,
    isOwn: request.isOwn,
  };

  const pictured =
    request.picture === undefined
      ? null
      : await guest.ask(request.picture, { signal: context.signal });

  if (pictured?.kind === 'stopped') {
    return toActRefused(pictured);
  }

  const reply = await guest.ask(request.ask, { signal: context.signal });

  if (reply.kind === 'page' || reply.kind === 'downloaded') {
    const read = await finishPage(plan, context, { ...request, reply, opened });

    return read.kind === 'page' && pictured?.kind === 'picture'
      ? withControlPicture(plan, context, read, pictured)
      : read;
  }

  if (reply.kind !== 'stopped') {
    throw new Error(`the desktop answered ${request.ask.kind} with ${reply.kind}`);
  }

  return toActRefused(reply);
}

type PageReply = Extract<GuestReply, { kind: 'downloaded' | 'page' }>;

interface FinishRequest extends PageAsk {
  readonly reply: PageReply;
  readonly opened: OpenedBy;
}

async function finishPage(
  plan: PageAskPlan,
  context: AttemptContext<ComputerScope>,
  request: FinishRequest,
): Promise<ActRefused | PageRead> {
  const reply = request.reply;

  const denied = await readDenied(context, reply.page);

  if (denied !== null) {
    await closeOpened(context, request, reply.page);

    return denied;
  }

  const solved = await solveChallenge({
    solver: plan.solver,
    context,
    guest: request.desktop.guest,
    page: reply.page,
  });

  // The page that follows a solved challenge may be on another site.
  const deniedNext = solved.page === reply.page ? null : await readDenied(context, solved.page);

  if (deniedNext !== null) {
    await closeOpened(context, request, solved.page);

    return deniedNext;
  }

  return {
    kind: 'page',
    opened: request.opened,
    staged: await stagePage(plan.files, context, solved.page),
    front: reply.front,
    isAtEnd: reply.kind === 'page' ? reply.isAtEnd : null,
    challenge: solved.note,
    ...(reply.kind === 'downloaded' ? { saved: { path: reply.path, bytes: reply.bytes } } : {}),
  };
}

// The refusal for a page of a site that a rule denies, or null.
async function readDenied(
  context: AttemptContext<ComputerScope>,
  page: GuestPage,
): Promise<ActRefused | null> {
  if (findSiteHost(page.address) === null) {
    return null;
  }

  const ruling = await context.checkDestination(page.address);

  return ruling.kind === 'deny' ? toSiteDenied(ruling.reason) : null;
}

export function toSiteDenied(reason: string): ActRefused {
  return buildRefused(
    'site-denied',
    `The page is on a site that a rule denies, so nothing of it was returned: ${reason}`,
  );
}

// Closes the tab that the ask opened, because the assistant never hears its name.
async function closeOpened(
  context: AttemptContext<ComputerScope>,
  request: PageAsk,
  page: GuestPage,
): Promise<void> {
  if (request.ask.kind === 'open') {
    await request.desktop.guest.ask({ kind: 'close', tab: page.tab }, { signal: context.signal });
  }
}

async function withControlPicture(
  plan: PageAskPlan,
  context: AttemptContext<ComputerScope>,
  read: PageRead,
  pictured: Extract<GuestReply, { kind: 'picture' }>,
): Promise<PageRead> {
  // The control's page may be another than the one read after it, and its site is judged too.
  const isSamePage =
    pictured.front.kind === 'browser' &&
    pictured.front.tab === read.staged.page.tab &&
    pictured.front.page === read.staged.page.page;

  const shown = isSamePage
    ? await stagePicture(plan.files, context, pictured.picture.base64)
    : null;

  return shown === null ? read : { ...read, shown };
}
