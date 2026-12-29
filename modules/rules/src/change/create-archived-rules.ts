import type { MemoryProjection, PolicyInput, ReadTx, WriteTx } from '@heynixie/kernel';
import type { ItemRead } from '@heynixie/versions';
import invariant from 'tiny-invariant';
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
  readonly retire: (
    tx: WriteTx<RulesScope>,
    rule: ListedRule,
  ) => Promise<{ readonly kind: string }>;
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
    writeRetired: async (tx: WriteTx<RulesScope>, rules: readonly ListedRule[], scope: string) => {
      for (const rule of rules) {
        if (rule.body === null || !isScopedTo(rule.body, scope)) {
          continue;
        }

        const retired = await ports.retire(tx, rule);

        invariant(
          retired.kind === 'applied',
          'retire the exact version archived in this transaction',
        );

        await tx.append({
          kind: archivedKind,
          subject: { type: 'rules.rule', id: rule.item.id },
          clear: {
            version: rule.version,
            changedSeq: rule.changedSeq,
            atMs: rule.atMs,
            scope,
            shortID: rule.shortID,
          },
        });
      }
    },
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

function isScopedTo(body: RuleBody, scope: string): boolean {
  return (
    hasOnlyScope(body.cause, scope) ||
    hasOnlyScope(
      body.subjects?.map((subject) => subject.type),
      scope,
    ) ||
    hasOnlyScope(body.effects, scope)
  );
}

function hasOnlyScope(names: readonly string[] | undefined, scope: string): boolean {
  return names !== undefined && names.length > 0 && names.every((name) => hasScope(name, scope));
}

function hasScope(name: string, scope: string): boolean {
  return name.startsWith(`${scope}.`);
}
