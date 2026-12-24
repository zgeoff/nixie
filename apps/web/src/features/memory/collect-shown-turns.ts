import type { OutputOf } from '@heynixie/contract';

export interface ShownVersion {
  readonly itemID: string;
  readonly version: number;
}

export interface ShownTurn {
  readonly turnID: string;
  readonly atMs: number;
  readonly versions: readonly ShownVersion[];
}

const SHOWN_MEMORY = /^memory:(?<itemID>.+)@(?<version>\d+)$/u;

// The turns that were shown a memory, each with the version of every item as it was then.
export function collectShownTurns(turns: OutputOf<'agent.turns'>): readonly ShownTurn[] {
  return turns
    .map((turn) => ({
      turnID: turn.turnID,
      atMs: turn.startedAtMs,
      versions: [...new Set(turn.shownItems)].flatMap((shown) => {
        const found = SHOWN_MEMORY.exec(shown);
        const itemID = found?.groups?.['itemID'];

        return itemID === undefined
          ? []
          : [{ itemID, version: Number(found?.groups?.['version']) }];
      }),
    }))
    .filter((turn) => turn.versions.length > 0);
}
