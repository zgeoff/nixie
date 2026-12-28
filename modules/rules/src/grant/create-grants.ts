import { isDeepStrictEqual } from 'node:util';
import type { ReadTx, SubjectRef, WiredRead, WiredReadPort, WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { RuleItems } from '../change/create-rule-items.ts';
import type { ListKeeper } from '../policy/types.ts';
import { buildGrantProbe } from '../propose/build-grant-probe.ts';
import { collectGrantChanges } from '../propose/collect-grant-changes.ts';
import type { GrantChange, GrantChangeInput } from '../propose/collect-grant-changes.ts';
import { collectRefusedPlaces } from '../propose/collect-refused-places.ts';
import type { RulesScope, RulesTables } from '../schema/rules-tables.ts';
import type { MatchFields, RuleBody, StoredRule, UseNames, WrittenRule } from '../types.ts';
import { collectPlaceReaches } from './collect-place-reaches.ts';
import { TASK_RULE_WRITTEN_KIND } from './constants.ts';
import type { takeBackGrantOutputSchema } from './constants.ts';
import { pickTakenBack } from './pick-taken-back.ts';
import type { TrimmedRule } from './pick-trimmed.ts';
import { pickVersionTrim } from './pick-version-trim.ts';
import { readListedPlaces } from './read-listed-places.ts';
import { renderGrantChange } from './render-grant-change.ts';
import { renderRefusedPlaces } from './render-refused-places.ts';
import type {
  Grant,
  GrantHistoryEntry,
  GrantProposal,
  ReadGrantChanges,
  RestoredFields,
} from './types.ts';

export interface GrantsDeps {
  readonly consent: GrantChangeInput['consent'];
  readonly items: Pick<RuleItems, 'edit' | 'list' | 'read' | 'retire'>;

  // the lists that a rule can name, such as @blocked, by name
  readonly placeLists: Readonly<Record<string, ListKeeper>>;
  readonly readActiveRules: (tx: ReadTx<RulesScope>) => Promise<readonly StoredRule[]>;
  readonly readEffects: (wired: WiredRead, operation: string) => readonly string[];
  readonly readZone: WiredReadPort<[], string>;
  readonly readUseNames: WiredReadPort<[], UseNames>;
  readonly writeRule: (tx: WriteTx<RulesScope>, body: RuleBody) => Promise<WrittenRule>;
  readonly writeRestoredOffer: (
    tx: WriteTx<RulesScope>,
    subject: SubjectRef,
    restored: readonly RestoredFields[],
  ) => Promise<void>;
}

type TakenFrom = { readonly subject: SubjectRef } | { readonly actionID: string };

type TakenBackRules = z.output<typeof takeBackGrantOutputSchema>;

export interface Grants {
  readonly readChanges: (
    tx: ReadTx<RulesScope>,
    subject: SubjectRef,
    grant: Grant,
  ) => Promise<ReadGrantChanges>;
  readonly readProposal: (
    tx: ReadTx<RulesScope>,
    subject: SubjectRef,
    grant: Grant,
  ) => Promise<GrantProposal>;
  readonly writeChange: (tx: WriteTx<RulesScope>, change: GrantChange) => Promise<WrittenRule>;

  // Null when the card or the subject wrote no rule.
  readonly writeTakenBack: (
    tx: WriteTx<RulesScope>,
    from: TakenFrom,
  ) => Promise<TakenBackRules | null>;

  // Takes out of the subject's rules each tool and place that the grant no longer has.
  readonly writeTrimmed: (
    tx: WriteTx<RulesScope>,
    subject: SubjectRef,
    grant: Pick<Grant, 'operations' | 'places'>,
    history?: readonly (readonly [seq: number, kept: Pick<Grant, 'operations' | 'places'>])[],
  ) => Promise<void>;
}

// What a card wrote in one rule, without the versions that only took it out again.
type WrittenRow = RulesTables['rules_task_rules'] & { readonly change: 'added' | 'excepted' };

interface OneTakenBack {
  readonly rule: string;

  // Both hold when the user changed one of a rule's 2 exceptions since: the other one goes.
  readonly isTakenBack: boolean;
  readonly staysPartly: boolean;
}

const grantPayload = z.object({ operations: z.array(z.string()) });

// The rules a grant's card writes, and what the end of the grant takes back of them.
export function createGrants(deps: GrantsDeps): Grants {
  const items = deps.items;

  const readChanges = async (
    tx: ReadTx<RulesScope>,
    subject: SubjectRef,
    grant: Grant,
  ): Promise<ReadGrantChanges> => {
    const rules = await deps.readActiveRules(tx);
    const places = await readListedPlaces(tx.wired, grant.places, deps.placeLists);

    const operations = grant.operations.map((operation) => ({
      operation,
      effects: deps.readEffects(tx.wired, operation),
    }));

    const probed = {
      subject,
      runType: grant.runType,
      actorID: grant.actorID,
      atMs: tx.nowMs,
    };

    const refused = collectRefusedPlaces({
      rules: rules.flatMap((rule) => (rule.body === null ? [] : [rule.body])),
      actions: operations.map((operation) => buildGrantProbe(probed, operation)),
      places,
    });

    const collected = collectGrantChanges({
      ...probed,
      consent: deps.consent,
      rules,
      operations,
      reaches: collectPlaceReaches(grant.places),
      mayRefuseAtPlace: refused.mayRefuse,
    });

    return { ...collected, refusedPlaces: renderRefusedPlaces(refused) };
  };

  // What a card changed in one rule, as the card left it and as it stands, or null once it is retired.
  const readHeld = async (tx: ReadTx<RulesScope>, row: WrittenRow) => {
    const heads = await items.list(tx, { state: 'active' });

    const head = heads.find((one) => one.item.id === row.item_id);

    if (head === undefined) {
      return null;
    }

    const granted = await items.read(tx, head.item, row.version);
    const current = await items.read(tx, head.item);

    return {
      head,
      rule: {
        change: row.change,
        blocks: row.blocks,
        leftFor: row.leaves_some === 1 ? { type: row.task_type, id: row.task_id } : null,
        granted: granted.kind === 'found' ? granted.item.body : null,
        current: current.kind === 'found' ? current.item.body : null,
        isUnchanged: head.version === row.version,
      },
    };
  };

  // Takes back what the card changed in one rule, as the rule stands now, and says what became of it, or
  // null when nothing of the card is in force there.
  const writeOneTakenBack = async (
    tx: WriteTx<RulesScope>,
    row: WrittenRow,
    isOver: boolean,
  ): Promise<OneTakenBack | null> => {
    const held = await readHeld(tx, row);

    if (held === null) {
      return null;
    }

    const head = held.head;
    const picked = pickTakenBack({ ...held.rule, isOver });

    const result = await match(picked)
      .with({ kind: 'gone' }, { kind: 'leave' }, () => Promise.resolve(null))
      .with({ kind: 'retire' }, () => items.retire(tx, head.item, head.version))
      .with({ kind: 'edit' }, async (edit) => {
        const edited = await items.edit(tx, head.item, { base: head.version, body: edit.body });

        if (edited.kind === 'applied') {
          await writeTakenOut(tx, row, edited.item.version);
        }

        return edited;
      })
      .exhaustive();

    return picked.kind === 'gone'
      ? null
      : {
          rule: head.shortID,
          isTakenBack: result?.kind === 'applied',
          staysPartly: result?.kind !== 'applied' || (picked.kind === 'edit' && picked.leavesSome),
        };
  };

  const writeOneTrimmed = async (
    tx: WriteTx<RulesScope>,
    row: WrittenRow,
    has: Pick<TrimmedRule, 'effects' | 'places'>,
    earlier: readonly GrantHistoryEntry[],
  ): Promise<readonly RestoredFields[]> => {
    const held = await readHeld(tx, row);

    if (held === null) {
      return [];
    }

    const written =
      earlier.length === 0
        ? undefined
        : await tx.db
            .selectFrom('rules_rule_changes')
            .select('seq')
            .where('item_id', '=', row.item_id)
            .where('version', '=', row.version)
            .where('kind', 'in', ['write', 'edit'])
            .executeTakeFirst();

    const head = held.head;
    const rule = { ...has, ...held.rule };
    const trimmed = pickVersionTrim(rule, earlier, written);

    if (trimmed.kind === 'leave') {
      return [];
    }

    const opened = await tx.readPayload(row.event_id);

    const saved = opened.kind === 'present' ? grantPayload.safeParse(opened.payload) : null;
    const operations = saved?.success === true ? saved.data.operations : [];

    const restored =
      operations.length === 0 ||
      earlier.length === 0 ||
      isDeepStrictEqual(trimmed, pickVersionTrim(rule, [], undefined))
        ? []
        : collectRestoredFields(rule).map((fields) => ({
            effects: fields.effects,
            impact: fields.impact,
            operations,
          }));

    if (trimmed.kind === 'retire') {
      const retired = await items.retire(tx, head.item, head.version);

      return retired.kind === 'applied' ? restored : [];
    }

    const edited = await items.edit(tx, head.item, { base: head.version, body: trimmed.body });

    invariant(edited.kind === 'applied', `a rule was ${edited.kind}, not trimmed`);

    await writeTakenOut(tx, row, edited.item.version);

    await tx.append({
      kind: TASK_RULE_WRITTEN_KIND,
      subject: { type: 'rules.rule', id: row.item_id },
      clear: {
        taskType: row.task_type,
        taskID: row.task_id,
        actionID: row.action_id,
        change: row.change,
        version: edited.item.version,
        blocks: trimmed.blocks,
        leavesSome: trimmed.leavesSome,
      },
      payload: { operations },
    });

    return restored;
  };

  return {
    readChanges,
    readProposal: async (tx, subject, grant) => {
      const proposed = await readChanges(tx, subject, grant);
      const zone = await deps.readZone(tx.wired);
      const names = await deps.readUseNames(tx.wired);

      const reader = { subject, zone, names };

      return {
        changes: proposed.changes.map((change) => renderGrantChange(change, reader)),
        mayStillAsk: proposed.mayStillAsk.map((asking) => asking.operation),
        refused: proposed.refused,
        refusedPlaces: proposed.refusedPlaces,
        elsewhere:
          grant.places.length === 0
            ? 'Other rules decide whether nixie asks before reaching a place outside nixie'
            : "Other rules decide whether nixie asks before reaching a place outside nixie that isn't in places",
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
    writeTrimmed: async (tx, subject, grant, history = []) => {
      const rows = await readWrittenRules(tx, { subject });

      const readEffects = (operations: readonly string[]) =>
        new Set(
          operations.flatMap((operation) => {
            const named = deps.readEffects(tx.wired, operation);

            return named.length === 0 ? [operation] : [...named];
          }),
        );

      const current = readEffects(grant.operations);

      const earlier = history.map(([seq, kept]) => ({
        seq,
        effects: readEffects(kept.operations),
        places: kept.places,
      }));

      const has = { effects: current, places: grant.places };
      const restored: RestoredFields[] = [];

      for (const row of rows) {
        restored.push(...(await writeOneTrimmed(tx, row, has, earlier)));
      }

      if (restored.length > 0) {
        await deps.writeRestoredOffer(tx, subject, restored);
      }
    },
    writeTakenBack: async (tx, from) => {
      const rows = await readWrittenRules(tx, from);

      if (rows.length === 0) {
        return null;
      }

      const undone = [];

      for (const row of rows) {
        const one = await writeOneTakenBack(tx, row, 'subject' in from);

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

// Marks a version that only takes a card's change out of a rule, so whoever ended the work doesn't
// count as the rule's writer.
async function writeTakenOut(
  tx: WriteTx<RulesScope>,
  row: WrittenRow,
  version: number,
): Promise<void> {
  await tx.append({
    kind: TASK_RULE_WRITTEN_KIND,
    subject: { type: 'rules.rule', id: row.item_id },
    clear: {
      taskType: row.task_type,
      taskID: row.task_id,
      actionID: row.action_id,
      change: 'taken-out',
      version,
      blocks: 0,
      leavesSome: false,
    },
  });
}

function collectRestoredFields(rule: TrimmedRule): readonly MatchFields[] {
  if (rule.change === 'added') {
    return rule.current === null ? [] : [rule.current];
  }

  const granted = rule.granted?.except ?? [];

  return granted
    .slice(Math.max(0, granted.length - rule.blocks))
    .filter((block) => (rule.current?.except ?? []).some((one) => isDeepStrictEqual(one, block)));
}

async function readWrittenRules(
  tx: ReadTx<RulesScope>,
  from: TakenFrom,
): Promise<readonly WrittenRow[]> {
  const written = tx.db.selectFrom('rules_task_rules').selectAll();

  const wanted =
    'subject' in from
      ? written.where('task_type', '=', from.subject.type).where('task_id', '=', from.subject.id)
      : written.where('action_id', '=', from.actionID);

  const rows = await wanted.execute();

  return rows.flatMap((row) =>
    row.change === 'taken-out' ? [] : [{ ...row, change: row.change }],
  );
}
