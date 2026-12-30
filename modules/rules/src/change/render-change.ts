import type { Description, DescriptionField } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { collectConditionFields } from '../mandate/collect-condition-fields.ts';
import { renderQuoted } from '../mandate/render-quoted.ts';
import { renderRuleWords } from '../mandate/render-rule-words.ts';
import type { Callers, NoteWriter, RuleBody, UseNames } from '../types.ts';
import type { RuleChange } from './is-widening.ts';
import type { StoredChange } from './to-stored-change.ts';

interface ChangeRenderOptions {
  readonly zone: string;

  // who wrote the note of the rule as it stands. A note that a card would bring is nixie's, because
  // your own change takes no card.
  readonly heldNoteBy: NoteWriter;
  readonly names: UseNames;
  readonly callers: Callers;
}

// What a card says of a rule change. It opens with the rule in words, and shows the name in quotes
// beside its label, because whoever asks for the change writes the name and it can read like a rule.
// change is the rule as it stands and as the change leaves it, or null when the rule can't be read.
export function renderChange(
  input: StoredChange,
  change: RuleChange | null,
  options: ChangeRenderOptions,
): Description {
  const toWords = (rule: RuleBody): string =>
    renderRuleWords(rule, { ...options, wording: 'plain' });

  const held = change === null || change.kind === 'write' ? null : change.before;

  const heldFields = (label: string): readonly DescriptionField[] =>
    held === null ? [] : collectConditionFields(held, { label, noteBy: options.heldNoteBy });

  const drawn = match(input)
    .with({ kind: 'write' }, (write) => ({
      sentence: `Add this rule: ${toWords(write.body)}`,
      fields: [
        toNameField('Name', write.body),
        ...collectConditionFields(write.body, { label: 'Rule', noteBy: 'nixie' }),
      ],
    }))
    .with({ kind: 'edit' }, (edit) => {
      const after = toWords(edit.body);

      return {
        sentence: `Change ${held === null ? `the rule ${edit.rule}` : 'this rule'} to: ${after}`,
        fields: [
          ...(held === null
            ? []
            : [toNameField('Name', held), { label: 'Before', value: toWords(held) }]),
          ...heldFields('Before'),
          ...(held?.name === edit.body.name ? [] : [toNameField('New name', edit.body)]),
          { label: 'After', value: after },
          ...collectConditionFields(edit.body, {
            label: 'After',
            noteBy: held?.note === edit.body.note ? options.heldNoteBy : 'nixie',
          }),
        ],
      };
    })
    .with({ kind: 'retire' }, { kind: 'restore' }, (ended) => {
      const verb = ended.kind === 'retire' ? 'Retire' : 'Restore';

      return {
        sentence:
          held === null ? `${verb} the rule ${ended.rule}` : `${verb} this rule: ${toWords(held)}`,
        fields: held === null ? [] : [toNameField('Name', held), ...heldFields('Rule')],
      };
    })
    .exhaustive();

  return { ...drawn, approveLabel: 'Apply the rule change' };
}

function toNameField(label: string, body: RuleBody): DescriptionField {
  return { label, value: renderQuoted(body.name) };
}
