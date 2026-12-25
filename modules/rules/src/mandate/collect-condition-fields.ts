import type { DescriptionField } from '@heynixie/kernel';
import type { RuleBody } from '../types.ts';
import { renderCondition } from './render-condition.ts';
import { renderMisleadingMarks } from './render-misleading-marks.ts';

export type NoteWriter = 'you' | 'nixie';

interface ConditionFieldOptions {
  // what the card calls the rule, such as Rule 2
  readonly label: string;
  readonly noteBy: NoteWriter;
}

// What a card says of a rule beside its words: the condition in words and as written, and the note
// with who wrote it, because a note of nixie's can say what the condition doesn't do.
export function collectConditionFields(
  rule: Pick<RuleBody, 'condition' | 'note'>,
  options: ConditionFieldOptions,
): readonly DescriptionField[] {
  const label = options.label;
  const condition = rule.condition;

  return [
    ...(condition === undefined
      ? []
      : [
          {
            label: `${label} condition`,
            value: renderMisleadingMarks(renderCondition({ condition, note: rule.note })),
          },
          { label: `${label} condition as written`, value: renderMisleadingMarks(condition) },
        ]),
    ...(rule.note === undefined
      ? []
      : [{ label: `${label} note by ${options.noteBy}`, value: rule.note }]),
  ];
}
