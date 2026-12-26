import type { ActionResult } from '@heynixie/kernel';

export interface CutActionParts {
  readonly findAction: () => Promise<ActionResult | null>;
  readonly sleep: (durationMs: number, signal: AbortSignal) => Promise<void>;
}

// How long an interrupted turn waits to learn which action it cut. An action that hears its signal
// settles within a few milliseconds.
const SETTLE_MS = 2000;

// The action that an interrupt called off, once it has settled, or null when none began or it is
// stuck, so a stuck action never holds the turn open.
export async function readCutActionID(parts: CutActionParts): Promise<string | null> {
  const over = new AbortController();

  const sleep = async () => {
    await parts.sleep(SETTLE_MS, over.signal);

    return null;
  };

  try {
    const found = await Promise.race([parts.findAction(), sleep()]);

    return found !== null && 'actionID' in found ? found.actionID : null;
  } finally {
    over.abort();
  }
}
