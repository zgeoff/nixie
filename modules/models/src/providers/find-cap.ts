import { isInUse } from '../choices/is-in-use.ts';
import type { Choices, ProviderRow } from '../types.ts';

export interface Cap {
  readonly model: string;
  readonly by: 'billing' | 'quota';
  readonly atMs: number;
}

// The cap that a provider is at, or null. One on a model that no choice names counts for nothing,
// because no request would ever end it.
export function findCap(
  row: Pick<ProviderRow, 'provider' | 'capped_at_ms' | 'capped_model' | 'capped_by'> | null,
  choices: Choices,
): Cap | null {
  if (row === null || row.capped_at_ms === null) {
    return null;
  }

  const model = row.capped_model;
  const by = row.capped_by;

  return model !== null && by !== null && isInUse(choices, { provider: row.provider, model })
    ? { model, by, atMs: row.capped_at_ms }
    : null;
}
