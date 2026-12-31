import type { MemoryProjection, PolicyInput, ReadTx } from '@heynixie/kernel';
import type { ItemRead } from '@heynixie/versions';
import { z } from 'zod';
import type { RulesScope } from '../schema/rules-tables.ts';
import type { ListedRule, RuleBody } from '../types.ts';

const archivedKind = 'rules.rule-archived';

const archive = z.object({
  version: z.number(),
  changedSeq: z.number(),
  atMs: z.number(),
  scope: z.string(),
  shortID: z.string(),
});

interface ArchivePorts {
  readonly readVersion: (
    tx: ReadTx<RulesScope>,
    ruleID: string,
    version: number,
  ) => Promise<ItemRead<RuleBody>>;
}

export function createArchivedRules(ports: ArchivePorts) {
  const archived = new Map<string, z.infer<typeof archive>>();

  const projection: MemoryProjection = {
    name: 'archived-rules',
    kinds: [archivedKind],
    apply: (event) => {
      archived.set(event.subject.id, archive.parse(event.clear));
    },
    forget: (event) => {
      archived.delete(event.subject.id);
    },
    clear: () => {
      archived.clear();
    },
  };

  return {
    projection,
    readForAttempts: async (
      tx: ReadTx<RulesScope>,
      input: PolicyInput,
      active: readonly ListedRule[],
    ) => {
      if (input.check.kind !== 'attempt' || archived.size === 0) {
        return active;
      }

      const activeIDs = new Set(active.map((rule) => rule.item.id));

      const held = [...active];

      for (const [id, saved] of archived) {
        if (
          activeIDs.has(id) ||
          !input.cause.some((subject) => hasScope(subject.type, saved.scope))
        ) {
          continue;
        }

        const item = { type: 'rules.rule', id } as const;

        const read = await ports.readVersion(tx, id, saved.version);

        if (read.kind === 'found' || read.kind === 'damaged') {
          held.push({
            body: read.kind === 'found' ? read.item.body : null,
            damage: read.kind === 'damaged' ? read.detail : null,
            item,
            shortID: saved.shortID,
            version: saved.version,
            changedSeq: saved.changedSeq,
            atMs: saved.atMs,
            state: 'retired',
          });
        }
      }

      return held;
    },
  };
}

function hasScope(name: string, scope: string): boolean {
  return name.startsWith(`${scope}.`);
}
