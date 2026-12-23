import { TAP_WINDOW_MS } from '../constants.ts';
import type { TapEvidence } from './tap-evidence.ts';

type WindowEvidence = Extract<TapEvidence, { kind: 'window' }>;

interface WindowTap {
  readonly passkeyID: string;

  // The lock as it stood at the tap. A window ends with any change of it.
  readonly lockNumber: number;
}

export interface TapWindows {
  // Opens the session's window, or starts it again.
  readonly open: (sessionID: string, tap: WindowTap) => void;

  // The session's window while it lasts, or null. A read never moves its end.
  readonly read: (sessionID: string) => WindowEvidence | null;
  readonly endSession: (sessionID: string) => void;
  readonly endPasskey: (passkeyID: string) => void;
  readonly clear: () => void;
}

// The window that a tap opens in the browser it was given in. It lives in memory, so a restart ends
// every one.
export function createTapWindows(now: () => number): TapWindows {
  const windows = new Map<string, WindowEvidence>();

  return {
    open: (sessionID, tap) => {
      windows.set(sessionID, {
        kind: 'window',
        passkeyID: tap.passkeyID,
        lockNumber: tap.lockNumber,
        untilMs: now() + TAP_WINDOW_MS,
      });
    },
    read: (sessionID) => {
      const window = windows.get(sessionID);

      return window === undefined || window.untilMs <= now() ? null : window;
    },
    endSession: (sessionID) => {
      windows.delete(sessionID);
    },
    endPasskey: (passkeyID) => {
      for (const [sessionID, window] of windows) {
        if (window.passkeyID === passkeyID) {
          windows.delete(sessionID);
        }
      }
    },
    clear: () => {
      windows.clear();
    },
  };
}
