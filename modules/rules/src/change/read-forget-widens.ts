import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { VersionedCore } from '@heynixie/versions';
import { match } from 'ts-pattern';
import type { RulesScope, RulesTables } from '../schema/rules-tables.ts';
import type { RuleBody } from '../types.ts';
import { isWidening } from './is-widening.ts';

// Whether forgetting the subject lets nixie do more, as retiring the same rule would. A rule in force
// that can't be read may be a deny, so forgetting it counts as widening. A retired rule decides
// nothing, and so does any other subject of the rules.
export async function readForgetWidens(
  items: Pick<
    VersionedCore<'rules', 'rule', RulesTables, RuleBody, never>,
    'list' | 'read' | 'subjectType'
  >,
  tx: ReadTx<RulesScope>,
  subject: SubjectRef,
): Promise<boolean> {
  if (subject.type !== items.subjectType) {
    return false;
  }

  const active = await items.list(tx, { state: 'active' });

  if (!active.some((head) => head.item.id === subject.id)) {
    return false;
  }

  const read = await items.read(tx, subject);

  return match(read)
    .with({ kind: 'found' }, (found) => isWidening({ kind: 'retire', before: found.item.body }))
    .with({ kind: 'damaged' }, () => true)
    .with({ kind: 'missing' }, { kind: 'forgotten' }, () => false)
    .exhaustive();
}
