import type { OperationArguments } from '../types.ts';
import { buildSuggestedRule } from './build-suggested-rule.ts';
import { toAlikeKey } from './to-alike-key.ts';
import type { AlikeGroup, CountedAnswer } from './types.ts';

// The answers to alike actions together. One to an operation that is gone, or whose action no rule
// can name any more, is left out.
export function collectAlikeGroups(
  answers: readonly CountedAnswer[],
  taken: ReadonlyMap<string, OperationArguments>,
): readonly AlikeGroup[] {
  const keyed = answers.flatMap((answer) => {
    const its = taken.get(answer.kept.operation);
    const rule = its === undefined ? null : buildSuggestedRule([answer.kept], its);

    return its === undefined || rule === null
      ? []
      : [{ key: toAlikeKey(answer.kept, its), taken: its, answer }];
  });

  return [...Map.groupBy(keyed, (entry) => entry.key).values()].flatMap((entries) => {
    const [first] = entries;
    const listed = entries.map((entry) => entry.answer);
    const approvals = listed.filter((answer) => answer.choice === 'approve');

    return first === undefined
      ? []
      : [
          {
            key: first.key,
            taken: first.taken,
            approvals,
            rejectedCount: listed.length - approvals.length,
          },
        ];
  });
}
