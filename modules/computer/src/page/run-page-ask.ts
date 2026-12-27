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
import { describeLeftOut, judgePage, readDenied } from './judge-page.ts';
import { stagePage, stagePicture } from './stage-page.ts';
import type { OpenedBy, PageRead } from './types.ts';

export interface PageAskPlan {
  readonly files: Pick<Files, 'stage'>;
  readonly solver: ChallengeSolver | null;
}

export interface PageAsk {
  readonly desktop: Desktop;

  // Interrupt the initial ask. Finish any ruling and its cleanup under the attempt deadline.
  readonly signal: AbortSignal;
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

  if (request.ask.kind === 'download' && !guest.checksDownloads) {
    return buildRefused('failed', 'This desktop cannot check the site before saving a download.');
  }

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

  const download: { origin: string | null; reason: string | null } = { origin: null, reason: null };

  const reply = await guest.ask(request.ask, {
    signal: request.signal,
    checkDownload: async (origin) => {
      download.reason = await readDenied(context, origin);

      download.origin = origin;

      return download.reason === null;
    },
  });

  if (download.reason !== null) {
    return refuseDownload(download.reason);
  }

  // Check again if the file came from a different site than the guest asked about.
  const denied =
    reply.kind === 'downloaded' && reply.from !== download.origin
      ? await discardDenied(context, guest, reply)
      : null;

  if (denied !== null) {
    return denied;
  }

  if (reply.kind === 'page' || reply.kind === 'downloaded') {
    const read = await finishPage(plan, context, { ...request, reply, opened });

    // the control may show through a frame that was left out
    return read.kind === 'page' && read.leftOut === null && pictured?.kind === 'picture'
      ? withControlPicture(plan, context, read, pictured)
      : read;
  }

  if (reply.kind !== 'stopped') {
    throw new Error(`the desktop answered ${request.ask.kind} with ${reply.kind}`);
  }

  return toActRefused(reply);
}

function refuseDownload(reason: string): ActRefused {
  return buildRefused(
    'site-denied',
    `The file came from a site that a rule denies, so it was not kept: ${reason}`,
  );
}

// Removes a download that came from a denied site, or gives null for one that stays.
async function discardDenied(
  context: AttemptContext<ComputerScope>,
  guest: Desktop['guest'],
  reply: Extract<GuestReply, { kind: 'downloaded' }>,
): Promise<ActRefused | null> {
  const reason = await readDenied(context, reply.from);

  if (reason === null) {
    return null;
  }

  const discarded = await guest.ask(
    { kind: 'discard-download', path: reply.path },
    { signal: context.signal },
  );

  if (discarded.kind !== 'done') {
    throw new Error(`the desktop answered discard-download with ${discarded.kind}`);
  }

  return refuseDownload(reason);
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
  const guest = request.desktop.guest;
  const reply = request.reply;

  const followUp =
    request.signal === context.signal ? context : { ...context, signal: request.signal };

  const judged = await judgePage(context, guest, {
    page: reply.page,
    signal: request.signal,
    mayHaveActed: request.ask.kind !== 'read',
  });

  if (judged.kind === 'refused') {
    await closeOpened(context, request, reply.page);

    return judged;
  }

  request.signal.throwIfAborted();

  const solved = await solveChallenge({
    solver: plan.solver,
    context: followUp,
    guest,
    page: judged.page,
  });

  // The page that follows a solved challenge may be on another site.
  const next =
    solved.page === judged.page
      ? judged
      : await judgePage(context, guest, {
          page: solved.page,
          signal: request.signal,
          mayHaveActed: true,
        });

  if (next.kind === 'refused') {
    await closeOpened(context, request, solved.page);

    return next;
  }

  request.signal.throwIfAborted();

  return {
    kind: 'page',
    opened: request.opened,
    staged: await stagePage(plan.files, followUp, next.page),
    front: reply.front,
    isAtEnd: reply.kind === 'page' ? reply.isAtEnd : null,
    challenge: solved.note,
    leftOut: next.leftOut,
    ...(reply.kind === 'downloaded' ? { saved: { path: reply.path, bytes: reply.bytes } } : {}),
  };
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

  if (!isSamePage) {
    return read;
  }

  // a frame that lay over the control may have gone since
  const host = findSiteHost(read.staged.page.address);

  const gone = pictured.shown.filter(
    (origin) => !read.staged.page.frames.includes(origin) && findSiteHost(origin) !== host,
  );

  for (const origin of gone) {
    const reason = await readDenied(context, origin);

    if (reason !== null) {
      const files = { ...read.staged.files, picture: null };

      return {
        ...read,
        staged: { ...read.staged, files },
        leftOut: describeLeftOut([reason]),
      };
    }
  }

  const shown = await stagePicture(plan.files, context, pictured.picture.base64);

  return shown === null ? read : { ...read, shown };
}
