import { findSiteHost } from '../page/find-site-host.ts';
import type { HandBackRead } from './write-hand-back.ts';

export interface HandBackWords {
  readonly hasRestarted: boolean;
  readonly sites?: string;
  readonly tabs?: string;
  readonly front?: string;
  readonly text?: string;
}

// What the assistant hears of a take-over that ended: the sites, the tabs and the window in front. A
// denied host is never named, and neither are the words of its page.
export function describeHandBack(
  read: HandBackRead | null,
  deniedHosts: ReadonlySet<string>,
): HandBackWords {
  if (read === null) {
    return { hasRestarted: false };
  }

  const isDenied = (address: string): boolean => deniedHosts.has(findSiteHost(address) ?? '');

  const nameSite = (origin: string): string =>
    isDenied(origin) ? 'a site that a rule denies' : toSite(origin);

  const words = pickFrontWords(read);

  const areWordsDenied = [getFrontAddress(read), ...read.frames].some((address) =>
    isDenied(address),
  );

  return {
    hasRestarted: read.hasRestarted,
    ...(read.origins.length === 0 ? {} : { sites: read.origins.map(nameSite).join(', then ') }),
    ...(read.tabs.length === 0
      ? {}
      : {
          tabs: read.tabs
            .map(
              (tab) => `${tab.tab} ${tab.origin === null ? 'a blank page' : nameSite(tab.origin)}`,
            )
            .join(', '),
        }),
    front: words.front,
    ...(words.text === '' || areWordsDenied ? {} : { text: words.text }),
  };
}

// A secure site by its host alone, and any other whole, so a plain address shows as one.
function toSite(origin: string): string {
  return origin.startsWith('https://') ? origin.slice('https://'.length) : origin;
}

function pickFrontWords(read: HandBackRead): { readonly front: string; readonly text: string } {
  const front = read.front;

  if (front.kind === 'other') {
    return { front: 'another window', text: front.title };
  }

  return {
    front: front.kind === 'browser' ? `browser tab ${front.tab}` : 'the terminal',
    text: read.text,
  };
}

// The address of the page in front, in a tab or a popup, or empty for any other window.
export function getFrontAddress(read: HandBackRead): string {
  return read.front.kind === 'terminal' ? '' : (read.front.address ?? '');
}
