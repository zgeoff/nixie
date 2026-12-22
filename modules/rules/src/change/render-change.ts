import type { Description } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { ChangeInput } from '../schema/constants.ts';
import type { RuleChange } from './is-widening.ts';

// What a card says of a rule change. change is the rule as it stands and as the change leaves it, or
// null when the rule can't be read.
export function renderChange(input: ChangeInput, change: RuleChange | null): Description {
  const before =
    change === null || change.kind === 'write'
      ? []
      : [{ label: 'Before', value: JSON.stringify(change.before) }];

  return match(input)
    .with({ kind: 'write' }, (write) => ({
      sentence: `Add the rule ${write.body.name}, which says ${write.body.ruling}`,
      fields: [{ label: 'Rule', value: JSON.stringify(write.body) }],
    }))
    .with({ kind: 'edit' }, (edit) => ({
      sentence: `Change the rule ${edit.rule} to say ${edit.body.ruling}`,
      fields: [...before, { label: 'After', value: JSON.stringify(edit.body) }],
    }))
    .with({ kind: 'retire' }, (retire) => ({
      sentence: `Retire the rule ${retire.rule}`,
      fields: before,
    }))
    .with({ kind: 'restore' }, (restore) => ({
      sentence: `Restore the rule ${restore.rule}`,
      fields: before,
    }))
    .exhaustive();
}
