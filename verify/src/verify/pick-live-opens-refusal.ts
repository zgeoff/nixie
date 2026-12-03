interface ExpectedOpens {
  readonly opened?: number | undefined;
  readonly minOpened?: number | undefined;
}

// A tab that opens its live stream again reads every topic, so a count of opens that has not moved
// shows that what changed on the page came over the stream that was already open.
export function pickLiveOpensRefusal(opened: number, expected: ExpectedOpens): string | null {
  if (expected.opened !== undefined && opened !== expected.opened) {
    return `the browser opened its live stream ${opened} times, not ${expected.opened}`;
  }

  if (expected.minOpened !== undefined && opened < expected.minOpened) {
    return `the browser opened its live stream ${opened} times, not at least ${expected.minOpened}`;
  }

  return null;
}
