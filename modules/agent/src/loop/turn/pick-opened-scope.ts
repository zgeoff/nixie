import type { LoopRecord } from '../state/types.ts';

// The scope the turn's first input recorded, so a turn's ends name the scope it acted for.
export function pickOpenedScope(
  records: readonly LoopRecord[],
  turnID: string,
): { readonly scopeID?: string } {
  const opening = records.find((record) => record.kind === 'input' && record.turnID === turnID);

  return opening?.kind === 'input' && opening.scopeID !== undefined
    ? { scopeID: opening.scopeID }
    : {};
}
