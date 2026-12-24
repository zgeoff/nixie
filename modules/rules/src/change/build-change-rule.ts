import type { InvalidInput, Operation, ReadTx, WriteTx } from '@heynixie/kernel';
import { done, invalid, refuse } from '@heynixie/kernel';
import type { VersionedCore } from '@heynixie/versions';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { checkCondition } from '../condition/check-condition.ts';
import type { Mandates } from '../mandate/create-mandates.ts';
import { changeInputSchema, changeOutputSchema, changeRefusalSchema } from '../schema/constants.ts';
import type { ChangeInput } from '../schema/constants.ts';
import type { RulesScope, RulesTables } from '../schema/rules-tables.ts';
import { readRuleRef } from '../tables/read-rule-ref.ts';
import type { RuleBody } from '../types.ts';
import { isWidening } from './is-widening.ts';
import type { RuleChange } from './is-widening.ts';
import { renderChange } from './render-change.ts';

export interface ChangeRuleDeps {
  readonly items: Pick<
    VersionedCore<'rules', 'rule', RulesTables, RuleBody, never>,
    'edit' | 'read' | 'restore' | 'retire' | 'write'
  >;
  readonly writeEmptyEnded: Mandates['writeEmptyEnded'];
}

// Writes, edits, retires or restores a rule. A change that could let more through widens access.
export function buildChangeRule(
  deps: ChangeRuleDeps,
): Operation<
  RulesScope,
  ChangeInput,
  z.output<typeof changeOutputSchema>,
  z.output<typeof changeRefusalSchema>
> {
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
      "Writes a rule, or edits, retires or restores one against the version you read. A change that could let more actions through widens access. A rule change can't be undone; change the rule again instead.",
    input: changeInputSchema,
    output: changeOutputSchema,
    refusal: changeRefusalSchema,
    check: (input) => collectConditionIssues(input),
    impact: async (input, tx) => {
      const change = await readChange(tx, input);

      return {
        changesData: true,
        undoable: false,
        destinations: [],
        widensAccess: change === null || isWidening(change),
      };
    },
    describe: async (input, tx) => {
      const change = await readChange(tx, input);

      return renderChange(input, change);
    },
    apply: async (tx, input) => {
      const result = await writeChange(tx, input);

      // A mandate ends with the last rule that is still as it wrote it.
      if (result.kind === 'applied' && (input.kind === 'edit' || input.kind === 'retire')) {
        await deps.writeEmptyEnded(tx, result.item.item.id);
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
