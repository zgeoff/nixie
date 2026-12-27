import type { GuestPage } from '@heynixie/computer-wire';
import type { AttemptContext } from '@heynixie/kernel';
import { buildRefused } from '../act/refuse-act.ts';
import { toActRefused } from '../act/to-act-refused.ts';
import type { ActRefused } from '../act/types.ts';
import type { GuestConnection } from '../session/types.ts';
import type { ComputerScope } from '../types.ts';
import { findSiteHost } from './find-site-host.ts';

export interface JudgedPage {
  readonly kind: 'judged';
  readonly page: GuestPage;

  // Why part of the page was left out, or null for a page that is whole. The page names no frame
  // that was.
  readonly leftOut: string | null;
}

// a page that shows a new site each time it is read is given up on
const READ_LIMIT = 4;

export interface FirstRead {
  readonly page: GuestPage;
  readonly signal?: AbortSignal;

  // Whether the ask that gave the page can have changed something.
  readonly mayHaveActed: boolean;
}

// The page without what a rule denies. A page of a denied site is refused whole. One that shows a
// denied site in a frame is read again without that frame, and has no picture.
export async function judgePage(
  context: AttemptContext<ComputerScope>,
  guest: Pick<GuestConnection, 'ask'>,
  first: FirstRead,
): Promise<ActRefused | JudgedPage> {
  const reasons = new Map<string, string | null>();
  const withheld = new Map<string, string>();

  let page = first.page;

  for (let read = 0; read < READ_LIMIT; read += 1) {
    const reason = await readDenied(context, page.address);

    if (reason !== null) {
      return toSiteDenied(reason);
    }

    const found = await readDeniedFrames(context, page, reasons);

    // A page of no web address, such as a blank one, has its own site among the frames.
    if (findSiteHost(page.address) === null && found.size > 0) {
      return toSiteDenied([...found.values()][0] ?? '');
    }

    const next = [...found].filter(([origin]) => !withheld.has(origin));

    if (next.length === 0) {
      const frames = page.frames.filter((origin) => !withheld.has(origin));
      const leftOut = withheld.size === 0 ? null : describeLeftOut([...withheld.values()]);

      return { kind: 'judged', page: { ...page, frames }, leftOut };
    }

    for (const [origin, denied] of next) {
      withheld.set(origin, denied);
    }

    // Finish checking a reply already in flight, but never start another read on take-over.
    first.signal?.throwIfAborted();

    const reply = await guest.ask(
      { kind: 'read', tab: page.tab, withPicture: false, withheld: [...withheld.keys()] },
      { signal: context.signal },
    );

    if (reply.kind === 'stopped') {
      return toActRefused({ ...reply, mayHaveActed: first.mayHaveActed });
    }

    if (reply.kind !== 'page') {
      throw new Error(`the desktop answered read with ${reply.kind}`);
    }

    page = reply.page;
  }

  return toSiteDenied([...withheld.values()][0] ?? '');
}

export function toSiteDenied(reason: string): ActRefused {
  return buildRefused(
    'site-denied',
    `The page is on a site that a rule denies, so nothing of it was returned: ${reason}`,
  );
}

// Why a rule denies the site of an address, or null when none does.
export async function readDenied(
  context: AttemptContext<ComputerScope>,
  address: string,
): Promise<string | null> {
  if (findSiteHost(address) === null) {
    return null;
  }

  const url = new URL(address);

  const site = url.protocol === 'blob:' ? url.origin : address;

  const ruling = await context.checkDestination(site);

  return ruling.kind === 'deny' ? ruling.reason : null;
}

// Each denied origin among the page's frames, with the reason. The reasons keep what was asked.
async function readDeniedFrames(
  context: AttemptContext<ComputerScope>,
  page: GuestPage,
  reasons: Map<string, string | null>,
): Promise<ReadonlyMap<string, string>> {
  const denied = new Map<string, string>();

  const host = findSiteHost(page.address);

  for (const origin of page.frames.filter((frame) => findSiteHost(frame) !== host)) {
    const known = reasons.get(origin);
    const reason = known === undefined ? await readDenied(context, origin) : known;

    reasons.set(origin, reason);

    if (reason !== null) {
      denied.set(origin, reason);
    }
  }

  return denied;
}

export function describeLeftOut(reasons: readonly string[]): string {
  return `Part of the page is from a site that a rule denies, so its words and the picture were left out: ${[...new Set(reasons)].join('; ')}`;
}
