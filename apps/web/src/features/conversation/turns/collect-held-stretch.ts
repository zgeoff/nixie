// The time that the page's windows cover. starts: when each window begins, oldest first. hasEarlier:
// whether something is left before the first one.
export interface HeldStretch {
  readonly starts: readonly number[];
  readonly hasEarlier: boolean;
}

// The windows as they stay on the page. Each new message moves the start of every page of messages, and
// a window that moved with it would be read anew. So a window begins where its page did when it first
// loaded, and only an older page adds one. Returns the held stretch itself when nothing changes.
export function collectHeldStretch(held: HeldStretch, read: HeldStretch): HeldStretch {
  if (!held.hasEarlier || read.starts.length === 0) {
    return held;
  }

  const oldest = held.starts[0] ?? Number.POSITIVE_INFINITY;
  const earlier = read.starts.filter((start) => start < oldest);

  return earlier.length === 0 && read.hasEarlier
    ? held
    : { starts: [...earlier, ...held.starts], hasEarlier: read.hasEarlier };
}
