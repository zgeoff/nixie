import type { ReadTx, SubjectRef, WiredRead, WiredReadPort, WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import type { RuleItems } from '../change/create-rule-items.ts';
import type { ListKeeper } from '../policy/types.ts';
import { buildTaskProbe } from '../propose/build-task-probe.ts';
import { collectRefusedPlaces } from '../propose/collect-refused-places.ts';
import { collectTaskRuleChanges } from '../propose/collect-task-rule-changes.ts';
import type { TaskRuleChange, TaskRuleInput } from '../propose/collect-task-rule-changes.ts';
import type { RulesScope, RulesTables } from '../schema/rules-tables.ts';
import type { RuleBody, StoredRule, WrittenRule } from '../types.ts';
import { collectPlaceReaches } from './collect-place-reaches.ts';
import type { takeBackTaskOutputSchema } from './constants.ts';
import { pickTakenBack } from './pick-taken-back.ts';
import { readListedPlaces } from './read-listed-places.ts';
import { renderRefusedPlaces } from './render-refused-places.ts';
import { renderTaskChange } from './render-task-change.ts';
import type { GrantChanges, RuledTask, TaskProposal } from './types.ts';

export interface TaskGrantsDeps {
  readonly consent: TaskRuleInput['consent'];
  readonly items: Pick<RuleItems, 'edit' | 'list' | 'read' | 'retire'>;

  // the lists that a rule can name, such as @blocked, by name
  readonly placeLists: Readonly<Record<string, ListKeeper>>;
  readonly readActiveRules: (tx: ReadTx<RulesScope>) => Promise<readonly StoredRule[]>;
  readonly readEffects: (wired: WiredRead, operation: string) => readonly string[];
  readonly readZone: WiredReadPort<[], string>;
  readonly writeRule: (tx: WriteTx<RulesScope>, body: RuleBody) => Promise<WrittenRule>;
}

// Every card of a task, once it ended, or one card while the task goes on.
type TakenFrom = { readonly task: SubjectRef } | { readonly actionID: string };

interface OneTakenBack {
  readonly rule: string;

  // Both hold when the user changed one of a rule's 2 exceptions since: the other one goes.
  readonly isTakenBack: boolean;
  readonly staysPartly: boolean;
}

type TakenBackRules = z.output<typeof takeBackTaskOutputSchema>;

export interface TaskGrants {
  readonly readChanges: (tx: ReadTx<RulesScope>, task: RuledTask) => Promise<GrantChanges>;
  readonly readProposal: (tx: ReadTx<RulesScope>, task: RuledTask) => Promise<TaskProposal>;
  readonly writeChange: (tx: WriteTx<RulesScope>, change: TaskRuleChange) => Promise<WrittenRule>;

  // Null when the card or the task wrote no rule.
  readonly writeTakenBack: (
    tx: WriteTx<RulesScope>,
    from: TakenFrom,
  ) => Promise<TakenBackRules | null>;
}

// The rules a task's card writes, and what the end of the task takes back of them.
export function createTaskGrants(deps: TaskGrantsDeps): TaskGrants {
  const items = deps.items;

  const readChanges = async (tx: ReadTx<RulesScope>, task: RuledTask): Promise<GrantChanges> => {
    const rules = await deps.readActiveRules(tx);
    const places = await readListedPlaces(tx.wired, task.places, deps.placeLists);

    const operations = task.operations.map((operation) => ({
      operation,
      effects: deps.readEffects(tx.wired, operation),
    }));

    const probed = {
      task: task.task,
      runType: task.runType,
      actorID: task.actorID,
      atMs: tx.nowMs,
    };

    const collected = collectTaskRuleChanges({
      ...probed,
      consent: deps.consent,
      rules,
      operations,
      reaches: collectPlaceReaches(task.places),
    });

    const refused = collectRefusedPlaces({
      rules: rules.flatMap((rule) => (rule.body === null ? [] : [rule.body])),
      actions: operations.map((operation) => buildTaskProbe(probed, operation)),
      places,
    });

    return { ...collected, refusedPlaces: renderRefusedPlaces(refused) };
  };

  // Takes back what the card changed in one rule, as the rule stands now, and says what became of it, or
  // null when nothing of the card is in force there.
  const writeOneTakenBack = async (
    tx: WriteTx<RulesScope>,
    row: RulesTables['rules_task_rules'],
    isTaskOver: boolean,
  ): Promise<OneTakenBack | null> => {
    const heads = await items.list(tx, { state: 'active' });

    const head = heads.find((one) => one.item.id === row.item_id);

    if (head === undefined) {
      return null;
    }

    const granted = await items.read(tx, head.item, row.version);
    const current = await items.read(tx, head.item);

    const picked = pickTakenBack({
      change: row.change,
      blocks: row.blocks,
      granted: granted.kind === 'found' ? granted.item.body : null,
      current: current.kind === 'found' ? current.item.body : null,
      isUnchanged: head.version === row.version,
      isTaskOver,
    });

    const result = await match(picked)
      .with({ kind: 'gone' }, { kind: 'leave' }, () => Promise.resolve(null))
      .with({ kind: 'retire' }, () => items.retire(tx, head.item, head.version))
      .with({ kind: 'edit' }, (edit) =>
        items.edit(tx, head.item, { base: head.version, body: edit.body }),
      )
      .exhaustive();

    return picked.kind === 'gone'
      ? null
      : {
          rule: head.shortID,
          isTakenBack: result?.kind === 'applied',
          staysPartly: result?.kind !== 'applied' || (picked.kind === 'edit' && picked.leavesSome),
        };
  };

  return {
    readChanges,
    readProposal: async (tx, task) => {
      const proposed = await readChanges(tx, task);
      const zone = await deps.readZone(tx.wired);

      const reader = { task: task.task, zone };

      return {
        changes: proposed.changes.map((change) => renderTaskChange(change, reader)),
        mayStillAsk: proposed.mayStillAsk,
        refused: proposed.refused,
        refusedPlaces: proposed.refusedPlaces,
        elsewhere:
          task.places.length === 0
            ? 'any call that reaches a place outside nixie. To let the task reach one, add it to places with tasks_change'
            : "any call that reaches a place outside nixie that isn't in places. To add one, use tasks_change",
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
    writeTakenBack: async (tx, from) => {
      const written = tx.db.selectFrom('rules_task_rules').selectAll();

      const rows = await (
        'task' in from
          ? written.where('task_type', '=', from.task.type).where('task_id', '=', from.task.id)
          : written.where('action_id', '=', from.actionID)
      ).execute();

      if (rows.length === 0) {
        return null;
      }

      const undone = [];

      for (const row of rows) {
        const one = await writeOneTakenBack(tx, row, 'task' in from);

        undone.push(one);
      }

      const told = undone.filter((one) => one !== null);

      return {
        takenBack: told.filter((one) => one.isTakenBack).map((one) => one.rule),
        left: told.filter((one) => one.staysPartly).map((one) => one.rule),
      };
    },
  };
}
