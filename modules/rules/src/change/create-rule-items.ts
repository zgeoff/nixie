import type { JsonObject, SubjectRef, WriteTx } from '@heynixie/kernel';
import type { EditRequest, VersionedCore, VersionsResult } from '@heynixie/versions';
import type { RulesScope, RulesTables } from '../schema/rules-tables.ts';
import type { NoteWriter, RuleBody } from '../types.ts';

type Core = VersionedCore<'rules', 'rule', RulesTables, RuleBody, never>;

type Result = VersionsResult<RuleBody>;

export interface RuleItems extends Pick<Core, 'history' | 'list' | 'read' | 'subjectType'> {
  // whether the app shipped the note's words, in a rule it wrote in your name
  readonly isShippedNote: (note: string) => boolean;

  // noteBy is who wrote the note when that isn't whoever acts
  readonly write: (tx: WriteTx<RulesScope>, body: RuleBody, noteBy?: NoteWriter) => Promise<Result>;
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
export function createRuleItems(core: Core, isShippedNote: RuleItems['isShippedNote']): RuleItems {
  // Marks the version itself, so a shipped note stays nixie's after a release words it another way.
  const buildClear = (body: RuleBody, noteBy?: NoteWriter): { clear?: JsonObject } => {
    const writer = body.note !== undefined && isShippedNote(body.note) ? 'nixie' : noteBy;

    return writer === undefined ? {} : { clear: { noteBy: writer } };
  };

  return {
    subjectType: core.subjectType,
    history: core.history,
    list: core.list,
    read: core.read,
    isShippedNote,
    write: (tx, body, noteBy) => core.write(tx, body, buildClear(body, noteBy)),
    edit: async (tx, item, edit) => {
      const result = await core.edit(tx, item, edit, buildClear(edit.body));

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
