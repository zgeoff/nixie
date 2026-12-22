import type { WorkContext } from './types.ts';

// When to look again at a turn that neither a commit nor a time may let go on, or null once the
// host is stopping.
export function readRecheckAtMs(ctx: WorkContext, recheckMs: number): Promise<number | null> {
  return ctx.signal.aborted
    ? Promise.resolve(null)
    : ctx.read((tx) => Promise.resolve(tx.nowMs + recheckMs));
}
