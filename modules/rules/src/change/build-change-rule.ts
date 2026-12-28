import type { InvalidInput, Operation, ReadTx, WiredReadPort, WriteTx } from '@heynixie/kernel';
import { done, invalid, refuse } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { checkCondition } from '../condition/check-condition.ts';
import type { Mandates } from '../mandate/create-mandates.ts';
import { readWordsZone } from '../policy/read-words-zone.ts';
import { changeInputSchema, changeOutputSchema, changeRefusalSchema } from '../schema/constants.ts';
import type { ChangeInput } from '../schema/constants.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import { readNoteWriters } from '../tables/read-note-writers.ts';
import { readRuleRef } from '../tables/read-rule-ref.ts';
import type { MatchFields, UseNames } from '../types.ts';
import type { RuleItems } from './create-rule-items.ts';
import { isWidening } from './is-widening.ts';
import type { RuleChange } from './is-widening.ts';
import { renderChange } from './render-change.ts';

export interface ChangeRuleDeps {
  // your actor's ID, which tells your notes from nixie's
  readonly you: string;
  readonly items: Pick<
    RuleItems,
    'edit' | 'isShippedNote' | 'list' | 'read' | 'restore' | 'retire' | 'write'
  >;
  readonly mandates: Pick<Mandates, 'writeEmptyEnded'>;
  readonly readZone: WiredReadPort<[], string>;
  readonly readUseNames: WiredReadPort<[], UseNames>;
}

type ChangeRefusal = z.output<typeof changeRefusalSchema>;

// Writes, edits, retires or restores a rule. A change that could let more through widens access.
export function buildChangeRule(
  deps: ChangeRuleDeps,
): Operation<RulesScope, ChangeInput, z.output<typeof changeOutputSchema>, ChangeRefusal> {
  const items = deps.items;

  const readChange = async (
    tx: ReadTx<RulesScope>,
    input: ChangeInput,
  ): Promise<RuleChange | null> => {
    if (input.kind === 'write') {
      return { kind: 'write', after: input.body };
    }

    const item = await readRuleRef(tx, input.rule);

    const read = item === null ? null : await items.read(tx, item);

    if (read?.kind !== 'found') {
      return null;
    }

    const before = read.item.body;

    return match(input)
      .with({ kind: 'edit' }, (edit): RuleChange => ({ kind: 'edit', before, after: edit.body }))
      .with({ kind: 'retire' }, (): RuleChange => ({ kind: 'retire', before }))
      .with({ kind: 'restore' }, (): RuleChange => ({ kind: 'restore', before }))
      .exhaustive();
  };

  // Why a change of a rule can't be made, told before anyone reads a card about it.
  const readRefusal = async (
    tx: ReadTx<RulesScope>,
    input: ChangeInput,
  ): Promise<ChangeRefusal | null> => {
    if (input.kind === 'write') {
      return null;
    }

    const heads = await items.list(tx, { state: 'any' });

    const head = heads.find((one) => one.shortID === input.rule);

    if (head === undefined) {
      return { code: 'missing' };
    }

    return head.version === input.base ? null : { code: 'stale', current: head.version };
  };

  const writeChange = async (tx: WriteTx<RulesScope>, input: ChangeInput) => {
    if (input.kind === 'write') {
      return items.write(tx, input.body);
    }

    const item = await readRuleRef(tx, input.rule);

    if (item === null) {
      return { kind: 'missing' } as const;
    }

    return match(input)
      .with({ kind: 'edit' }, (edit) => items.edit(tx, item, { base: edit.base, body: edit.body }))
      .with({ kind: 'retire' }, (retire) => items.retire(tx, item, retire.base))
      .with({ kind: 'restore' }, (restore) => items.restore(tx, item, restore.base))
      .exhaustive();
  };

  return {
    description:
      "Writes a rule for what you may do without asking, or edits, retires or restores one, and returns its short ID and version. Use it for a rule that should last. For more freedom for a while, use rules_propose_mandate. Read the rules with rules_list first, and give the version you read as base. A change that lets you do more goes on a card for {{ owner.name }}, unless a rule that {{ owner.name }} wrote lets you make it without asking. A rule change can't be undone, so change the rule again instead.",
    toolName: 'rules_change',
    input: changeInputSchema,
    output: changeOutputSchema,
    refusal: changeRefusalSchema,
    describeRefusal,
    check: async (input, tx) => {
      const refusal = await readRefusal(tx, input);

      return refusal === null ? collectConditionIssues(input) : { kind: 'refused', refusal };
    },
    impact: async (input, tx) => {
      const change = await readChange(tx, input);

      const item = input.kind === 'write' ? null : await readRuleRef(tx, input.rule);

      return {
        changesData: true,
        undoable: false,
        destinations: [],
        widensAccess: change === null || isWidening(change),

        // Any other change of the rule closes the card.
        ...(item === null ? {} : { uses: [item] }),
      };
    },
    describe: async (input, tx) => {
      const change = await readChange(tx, input);

      const item = input.kind === 'write' ? null : await readRuleRef(tx, input.rule);
      const held = change === null || change.kind === 'write' ? null : change.before;

      // An edit shows both versions, including names and times that the edit removes.
      const shown = [held, 'body' in input ? input.body : null];
      const hasExpiry = shown.some((rule) => rule?.expiresAtMs !== undefined);
      const zone = hasExpiry ? await readWordsZone(deps.readZone, tx.wired) : 'UTC';

      const writers =
        item === null ? null : await readNoteWriters(tx, [{ item, body: held }], deps);

      const heldNoteBy = item === null ? undefined : writers?.get(item.id);

      const needsNames = shown.some(
        (rule) =>
          rule !== null &&
          (hasUseIDs(rule, rule.ruling === 'allow') ||
            (rule.except ?? []).some((block) => hasUseIDs(block, rule.ruling !== 'allow'))),
      );

      const names: UseNames = needsNames ? await deps.readUseNames(tx.wired) : new Map();

      return renderChange(input, change, { zone, heldNoteBy: heldNoteBy ?? 'nixie', names });
    },
    apply: async (tx, input) => {
      const result = await writeChange(tx, input);

      // A mandate ends with the last rule that is still as it wrote it.
      if (result.kind === 'applied' && (input.kind === 'edit' || input.kind === 'retire')) {
        await deps.mandates.writeEmptyEnded(tx, result.item.item.id);
      }

      return match(result)
        .with({ kind: 'applied' }, (applied) =>
          done({ rule: applied.item.shortID, version: applied.item.version }),
        )
        .with({ kind: 'stale' }, (stale) => refuse({ code: 'stale', current: stale.current }))
        .with({ kind: 'unchanged' }, () => refuse({ code: 'unchanged' }))
        .with({ kind: 'missing' }, { kind: 'refused' }, () => refuse({ code: 'missing' }))
        .with({ kind: 'damaged' }, (damaged) => refuse({ code: 'damaged', detail: damaged.detail }))
        .exhaustive();
    },
  };
}

function describeRefusal(refusal: ChangeRefusal): string {
  return match(refusal)
    .with(
      { code: 'stale' },
      (stale) =>
        `The rule changed since you read it, and is at version ${String(stale.current)} now. Read it again, then send the change with that version as base.`,
    )
    .with({ code: 'missing' }, () => 'No rule has that short ID.')
    .with({ code: 'unchanged' }, () => 'The rule already says that, so nothing changed.')
    .with({ code: 'damaged' }, (damaged) => `The rule can't be read: ${damaged.detail}.`)
    .exhaustive();
}

function collectConditionIssues(input: ChangeInput): readonly InvalidInput[] {
  if (input.kind !== 'write' && input.kind !== 'edit') {
    return [];
  }

  const condition = input.body.condition;

  if (condition === undefined) {
    return [];
  }

  const checked = checkCondition({ cel: condition, note: input.body.note });

  return checked.ok ? [] : [invalid(['body', 'condition'], `${checked.fault}: ${checked.detail}`)];
}

// An allow describes the whole type when any entry covers it. Exceptions reverse the ruling.
function hasUseIDs(fields: MatchFields, isAllow: boolean): boolean {
  const uses = fields.uses;

  if (uses === undefined) {
    return false;
  }

  if (!isAllow) {
    return uses.some((use) => use.in !== undefined);
  }

  const wholeTypes = new Set(uses.filter((use) => use.in === undefined).map((use) => use.type));

  return uses.some((use) => !wholeTypes.has(use.type));
}
