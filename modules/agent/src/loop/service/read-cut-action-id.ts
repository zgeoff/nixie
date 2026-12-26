import type { ActionResult } from '@heynixie/kernel';

export interface CutActionParts {
  readonly readStarted: () => string | null;
  readonly findAction: () => Promise<ActionResult | null>;
  readonly sleep: (durationMs: number, signal: AbortSignal) => Promise<void>;
}

// How long an interrupted turn waits to learn which action it cut. An action that hears its signal
// settles within a few milliseconds.
const SETTLE_MS = 2000;

// A settled lookup takes precedence because a write that announced an ID can roll back.
// Only a timeout needs the ID that the action announced when it started.
export async function readCutActionID(parts: CutActionParts): Promise<string | null> {
  const over = new AbortController();

  const sleep = async () => {
    await parts.sleep(SETTLE_MS, over.signal);

    return 'timeout' as const;
  };

  try {
    const found = await Promise.race([parts.findAction(), sleep()]);

    if (found === 'timeout') {
      return parts.readStarted();
    }

    return found !== null && 'actionID' in found ? found.actionID : null;
  } finally {
    over.abort();
  }
}
