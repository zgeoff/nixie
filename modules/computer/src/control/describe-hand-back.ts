import type { HandBackRead } from './write-hand-back.ts';

export interface HandBackWords {
  readonly hasRestarted: boolean;
  readonly sites?: string;
  readonly tabs?: string;
  readonly front?: string;
  readonly text?: string;
}

// What the assistant hears of a take-over that ended: the sites, the tabs and the window in front.
export function describeHandBack(read: HandBackRead | null): HandBackWords {
  if (read === null) {
    return { hasRestarted: false };
  }

  const words = pickFrontWords(read);

  return {
    hasRestarted: read.hasRestarted,
    ...(read.origins.length === 0 ? {} : { sites: read.origins.map(toSite).join(', then ') }),
    ...(read.tabs.length === 0
      ? {}
      : {
          tabs: read.tabs
            .map((tab) => `${tab.tab} ${tab.origin === null ? 'a blank page' : toSite(tab.origin)}`)
            .join(', '),
        }),
    front: words.front,
    ...(words.text === '' ? {} : { text: words.text }),
  };
}

function pickFrontWords(read: HandBackRead): { readonly front: string; readonly text: string } {
  const front = read.front;

  if (front.kind === 'browser') {
    return { front: `browser tab ${front.tab}`, text: read.text };
  }

  // The terminal's lines hold what was typed there.
  return front.kind === 'terminal'
    ? { front: 'the terminal', text: '' }
    : { front: 'another window', text: front.title };
}

// A secure site by its host alone, and any other whole, so a plain address shows as one.
function toSite(origin: string): string {
  return origin.startsWith('https://') ? origin.slice('https://'.length) : origin;
}
