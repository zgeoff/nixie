export interface SeenVersion {
  // the version of the description that the user read, or null for an action nixie can't describe
  readonly version: string | null;

  // whether nixie has said that this version is stale, so the user knows to read the card again
  readonly isRefused: boolean;
}

// The version an answer names. The card keeps the version it first showed when nixie draws a new
// one, because the user may not have noticed. Once nixie refuses that version, the card says so and
// takes the version it shows, or the next one when the new one has not arrived yet.
export function pickSeenVersion(seen: SeenVersion, shown: string | null): SeenVersion {
  return seen.isRefused && shown !== seen.version ? { version: shown, isRefused: false } : seen;
}
