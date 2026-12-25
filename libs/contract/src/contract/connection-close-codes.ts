// Why nixie closed a live connection, as its page reads it from the close. A page that reads tooSlow, or
// a code that is not here, such as the 1006 of a nixie that went away, opens the connection again.
export const connectionCloseCodes = {
  sessionEnded: 4401,

  // The operation that opens the connection ended in anything but done, which the first message says.
  refused: 4403,
  tooSlow: 4408,
  locked: 4423,
} as const;
