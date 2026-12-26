import type { TableEntry } from '../source/collect-table-inventory.ts';

export type FollowUp =
  | { readonly kind: 'set-bootstrap'; readonly names: readonly string[]; readonly detail: string }
  | { readonly kind: 'unset'; readonly names: readonly string[]; readonly detail: string }
  | { readonly kind: 'pair-again'; readonly tables: readonly string[]; readonly detail: string }
  | {
      readonly kind: 'keep-source';
      readonly feature: string;
      readonly tables: readonly string[];
      readonly rows: number;
      readonly detail: string;
    }
  | {
      readonly kind: 'dropped';
      readonly table: string;
      readonly rows: number;
      readonly detail: string;
    }

  // What v1 left on the sandbox host, by the name each has there.
  | {
      readonly kind: 'delete-sandboxes' | 'keep-sandboxes';
      readonly names: readonly string[];
      readonly detail: string;
    }

  // A step that belongs to no one importer.
  | { readonly kind: 'general'; readonly detail: string }

  // What an importer leaves for the owner to do.
  | { readonly kind: 'by-hand'; readonly importer: string; readonly detail: string };

// v1 read these from its environment and kept no copy in nixie.db, so no import can carry them.
const BOOTSTRAP_NAMES = ['NIXIE_OWNER_NAME', 'NIXIE_OWNER_ZONE', 'NIXIE_WAKE_AFTER'];

export function collectFollowUps(tables: readonly TableEntry[]): FollowUp[] {
  const steps: FollowUp[] = [
    {
      kind: 'set-bootstrap',
      names: BOOTSTRAP_NAMES,
      detail:
        'Start v2 with each of these set as v1 ran with it. v2 keeps no stored setting for them yet.',
    },
    {
      kind: 'set-bootstrap',
      names: ['NIXIE_HOST_ADDRESSES', 'NIXIE_EGRESS_DENY'],
      detail:
        'Start v2 with these set to what v1 ran with as IMP_HOST_ADDRESSES and IMP_EGRESS_DENY, so nixie never reaches the same addresses.',
    },
    {
      kind: 'unset',
      names: ['NIXIE_DEFINITIONS_DIR'],
      detail:
        'v2 reads no definitions folder. The import converts what v1 last read from it once, and lists what it could not convert.',
    },
  ];

  const signIns = tables.filter((entry) => entry.class === 'not-supported' && entry.rows > 0);

  if (signIns.length > 0) {
    steps.push({
      kind: 'pair-again',
      tables: signIns.map((entry) => entry.table),
      detail:
        'v2 takes no v1 sign-ins or push subscriptions. Pair each device again with an operator code, then turn on notices in it.',
    });
  }

  const waiting = Map.groupBy(
    tables.filter((entry) => entry.class === 'no-feature-yet' && entry.rows > 0),
    (entry) => entry.feature ?? entry.table,
  );

  for (const [feature, entries] of waiting) {
    steps.push({
      kind: 'keep-source',
      feature,
      tables: entries.map((entry) => entry.table),
      rows: entries.reduce((sum, entry) => sum + entry.rows, 0),
      detail: `v2 has no ${feature} feature yet. Keep the v1 source, so its rows import when the feature lands.`,
    });
  }

  for (const entry of tables) {
    if (entry.class === 'lapsed' && entry.rows > 0) {
      steps.push({
        kind: 'dropped',
        table: entry.table,
        rows: entry.rows,
        detail: entry.reason ?? 'lapsed in v1',
      });
    }
  }

  return steps;
}
