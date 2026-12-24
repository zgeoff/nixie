import type { Description } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { renderRuleWords } from '../mandate/render-rule-words.ts';
import type { ChangeInput } from '../schema/constants.ts';
import type { RuleBody } from '../types.ts';
import type { RuleChange } from './is-widening.ts';

// What a card says of a rule change, with each rule in words. change is the rule as it stands and as
// the change leaves it, or null when the rule can't be read.
export function renderChange(
  input: ChangeInput,
  change: RuleChange | null,
  zone: string,
): Description {
  const held = change === null || change.kind === 'write' ? null : change.before;
  const shortID = input.kind === 'write' ? '' : input.rule;
  const name = held === null ? shortID : `"${held.name}"`;

  return match(input)
    .with({ kind: 'write' }, (write) => ({
      sentence: `Add the rule "${write.body.name}"`,
      fields: buildRuleFields('Rule', write.body, zone),
    }))
    .with({ kind: 'edit' }, (edit) => ({
      sentence: `Change the rule ${name}`,
      fields: [
        ...(held === null ? [] : buildRuleFields('Before', held, zone)),
        ...(held === null || held.name === edit.body.name
          ? []
          : [{ label: 'New name', value: edit.body.name }]),
        ...buildRuleFields('After', edit.body, zone),
      ],
    }))
    .with({ kind: 'retire' }, () => ({
      sentence: `Retire the rule ${name}`,
      fields: held === null ? [] : buildRuleFields('Rule', held, zone),
    }))
    .with({ kind: 'restore' }, () => ({
      sentence: `Restore the rule ${name}`,
      fields: held === null ? [] : buildRuleFields('Rule', held, zone),
    }))
    .exhaustive();
}

function buildRuleFields(label: string, body: RuleBody, zone: string): Description['fields'] {
  return [
    { label, value: renderRuleWords(body, zone, 'plain') },
    ...(body.condition === undefined
      ? []
      : [{ label: `${label} condition`, value: body.condition }]),
    ...(body.note === undefined ? [] : [{ label: `${label} note`, value: body.note }]),
  ];
}
