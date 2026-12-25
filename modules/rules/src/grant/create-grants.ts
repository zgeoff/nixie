import type { ReadTx, SubjectRef, WiredRead, WiredReadPort, WriteTx } from '@heynixie/kernel';
import type { VersionedCore } from '@heynixie/versions';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { collectGrantChanges } from '../propose/collect-grant-changes.ts';
import type {
  GrantChange,
  GrantChangeInput,
  GrantChanges,
} from '../propose/collect-grant-changes.ts';
import type { RulesScope, RulesTables } from '../schema/rules-tables.ts';
import type { RuleBody, StoredRule, WrittenRule } from '../types.ts';
import { pickTakenBack } from './pick-taken-back.ts';
import { renderGrantChange } from './render-grant-change.ts';
import type { Grant, GrantProposal } from './types.ts';

export interface GrantsDeps {
  readonly consent: GrantChangeInput['consent'];
  readonly items: Pick<
    VersionedCore<'rules', 'rule', RulesTables, RuleBody, never>,
    'edit' | 'list' | 'read' | 'retire'
  >;
  readonly readActiveRules: (tx: ReadTx<RulesScope>) => Promise<readonly StoredRule[]>;
  readonly readEffects: (wired: WiredRead, operation: string) => readonly string[];
  readonly readZone: WiredReadPort<[], string>;
  readonly writeRule: (tx: WriteTx<RulesScope>, body: RuleBody) => Promise<WrittenRule>;
}

export interface Grants {
  readonly readChanges: (
    tx: ReadTx<RulesScope>,
    subject: SubjectRef,
    grant: Grant,
  ) => Promise<GrantChanges>;
  readonly readProposal: (
    tx: ReadTx<RulesScope>,
    subject: SubjectRef,
    grant: Grant,
  ) => Promise<GrantProposal>;
  readonly writeChange: (tx: WriteTx<RulesScope>, change: GrantChange) => Promise<WrittenRule>;
  readonly writeTakenBack: (tx: WriteTx<RulesScope>, subject: SubjectRef) => Promise<void>;
}

// The rules a grant's card writes, and what the end of the grant takes back of them.
export function createGrants(deps: GrantsDeps): Grants {
  const items = deps.items;

  const readChanges = async (
    tx: ReadTx<RulesScope>,
    subject: SubjectRef,
    grant: Grant,
  ): Promise<GrantChanges> => {
    const rules = await deps.readActiveRules(tx);

    return collectGrantChanges({
      consent: deps.consent,
      rules,
      subject,
      runType: grant.runType,
      actorID: grant.actorID,
      operations: grant.operations.map((operation) => ({
        operation,
        effects: deps.readEffects(tx.wired, operation),
      })),
      atMs: tx.nowMs,
    });
  };

  // Takes back what the card changed in one rule, as the rule stands now.
  const writeOneTakenBack = async (
    tx: WriteTx<RulesScope>,
    row: RulesTables['rules_task_rules'],
  ): Promise<void> => {
    const heads = await items.list(tx, { state: 'active' });

    const head = heads.find((one) => one.item.id === row.item_id);

    if (head === undefined) {
      return;
    }

    const granted = await items.read(tx, head.item, row.version);
    const current = await items.read(tx, head.item);

    const picked = pickTakenBack({
      change: row.change,
      granted: granted.kind === 'found' ? granted.item.body : null,
      current: current.kind === 'found' ? current.item.body : null,
      isUnchanged: head.version === row.version,
    });

    await match(picked)
      .with({ kind: 'leave' }, () => Promise.resolve())
      .with({ kind: 'retire' }, async () => {
        await items.retire(tx, head.item, head.version);
      })
      .with({ kind: 'edit' }, async (edit) => {
        await items.edit(tx, head.item, { base: head.version, body: edit.body });
      })
      .exhaustive();
  };

  return {
    readChanges,
    readProposal: async (tx, subject, grant) => {
      const proposed = await readChanges(tx, subject, grant);
      const zone = await deps.readZone(tx.wired);

      const reader = { subject, zone };

      return {
        changes: proposed.changes.map((change) => renderGrantChange(change, reader)),
        mayStillAsk: proposed.mayStillAsk,
        refused: proposed.refused,
      };
    },
    writeChange: async (tx, change) => {
      if (change.rule === null) {
        return deps.writeRule(tx, change.body);
      }

      const edited = await items.edit(tx, change.rule.item, {
        base: change.rule.version,
        body: change.body,
      });

      // The change was worked out in this transaction, so nothing moved the rule since.
      invariant(edited.kind === 'applied', `a rule was ${edited.kind}, not excepted`);

      return edited.item;
    },
    writeTakenBack: async (tx, subject) => {
      const rows = await tx.db
        .selectFrom('rules_task_rules')
        .selectAll()
        .where('task_type', '=', subject.type)
        .where('task_id', '=', subject.id)
        .execute();

      for (const row of rows) {
        await writeOneTakenBack(tx, row);
      }
    },
  };
}
