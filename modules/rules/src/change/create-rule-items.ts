import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import type { EditRequest, VersionedCore, VersionsResult } from '@heynixie/versions';
import type { RulesScope, RulesTables } from '../schema/rules-tables.ts';
import type { RuleBody } from '../types.ts';

type Core = VersionedCore<'rules', 'rule', RulesTables, RuleBody, never>;

type Result = VersionsResult<RuleBody>;

export interface RuleItems extends Pick<
  Core,
  'history' | 'list' | 'read' | 'subjectType' | 'write'
> {
  readonly edit: (
    tx: WriteTx<RulesScope>,
    item: SubjectRef,
    edit: EditRequest<RuleBody>,
  ) => Promise<Result>;
  readonly retire: (tx: WriteTx<RulesScope>, item: SubjectRef, base: number) => Promise<Result>;
  readonly restore: (tx: WriteTx<RulesScope>, item: SubjectRef, base: number) => Promise<Result>;
}

// The rules as every part of the feature changes them. A change closes each open card about another
// change of the same rule, because that card shows a rule that is no longer so.
export function createRuleItems(core: Core): RuleItems {
  return {
    subjectType: core.subjectType,
    history: core.history,
    list: core.list,
    read: core.read,
    write: core.write,
    edit: async (tx, item, edit) => {
      const result = await core.edit(tx, item, edit);

      return writeCardsClosed(tx, result);
    },
    retire: async (tx, item, base) => {
      const result = await core.retire(tx, item, base);

      return writeCardsClosed(tx, result);
    },
    restore: async (tx, item, base) => {
      const result = await core.restore(tx, item, base);

      return writeCardsClosed(tx, result);
    },
  };
}

async function writeCardsClosed(tx: WriteTx<RulesScope>, result: Result): Promise<Result> {
  if (result.kind === 'applied') {
    await tx.withdrawQuestions({ type: 'rules.rule', id: result.item.item.id });
  }

  return result;
}
