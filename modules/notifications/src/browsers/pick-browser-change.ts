import type { Registration } from '../types.ts';

export interface KeptBrowser {
  readonly browserID: string;
  readonly sessionID: string;

  // null when nixie can't read it any more.
  readonly registration: Registration | null;
}

export interface AskedBrowser {
  readonly sessionID: string;
  readonly registration: Registration;
}

export type BrowserChange =
  | { readonly kind: 'same'; readonly browserID: string }
  | {
      readonly kind: 'new';

      // The browsers whose place it takes.
      readonly replaces: readonly string[];
      readonly isFirst: boolean;
    };

// The same registration of a session again keeps its browser, and another takes the place of every older
// one of the session or of the endpoint.
export function pickBrowserChange(
  kept: readonly KeptBrowser[],
  asked: AskedBrowser,
): BrowserChange {
  const same = kept.find(
    (one) => one.sessionID === asked.sessionID && isSame(one.registration, asked.registration),
  );

  if (same !== undefined) {
    return { kind: 'same', browserID: same.browserID };
  }

  const replaced = kept.filter(
    (one) =>
      one.sessionID === asked.sessionID ||
      one.registration?.endpoint === asked.registration.endpoint,
  );

  return {
    kind: 'new',
    replaces: replaced.map((one) => one.browserID),
    isFirst: kept.length === 0,
  };
}

function isSame(kept: Registration | null, asked: Registration): boolean {
  return (
    kept !== null &&
    kept.endpoint === asked.endpoint &&
    kept.p256dh === asked.p256dh &&
    kept.auth === asked.auth
  );
}
