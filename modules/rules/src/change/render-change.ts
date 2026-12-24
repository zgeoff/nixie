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
  const rule = held === null ? `the rule ${shortID}` : renderRule(held.name, held.ruling);

  return match(input)
    .with({ kind: 'write' }, (write) => ({
      sentence: `Add ${renderRule(write.body.name, write.body.ruling)}`,
      fields: buildRuleFields('Rule', write.body, zone),
    }))
    .with({ kind: 'edit' }, (edit) => ({
      sentence: `Change ${held === null ? rule : renderRule(held.name, held.ruling, edit.body.ruling)}`,
      fields: [
        ...(held === null ? [] : buildRuleFields('Before', held, zone)),
        ...(held === null || held.name === edit.body.name
          ? []
          : [{ label: 'New name', value: edit.body.name }]),
        ...buildRuleFields('After', edit.body, zone),
      ],
    }))
    .with({ kind: 'retire' }, () => ({
      sentence: `Retire ${rule}`,
      fields: held === null ? [] : buildRuleFields('Rule', held, zone),
    }))
    .with({ kind: 'restore' }, () => ({
      sentence: `Restore ${rule}`,
      fields: held === null ? [] : buildRuleFields('Rule', held, zone),
    }))
    .exhaustive();
}

// Whoever asks for the change writes the name, so what the rule does comes before it. next is the kind of
// rule that an edit makes of it.
function renderRule(
  name: string,
  ruling: RuleBody['ruling'],
  next: RuleBody['ruling'] = ruling,
): string {
  const change = next === ruling ? '' : ` into one that ${renderEffect(next)}`;

  return `a rule that ${renderEffect(ruling)}${change}: ${renderQuoted(name)}`;
}

function renderEffect(ruling: RuleBody['ruling']): string {
  return match(ruling)
    .with('allow', () => 'lets nixie act without asking')
    .with('ask', () => 'makes nixie ask you first')
    .with('deny', () => 'stops nixie from acting')
    .exhaustive();
}

// The characters that turn the direction of the text around them or start a new line, which JSON leaves
// as they are.
const TURNING = /[\p{Bidi_Control}\p{Zl}\p{Zp}]/gu;

// The marks that a reader takes for the double quote around the name.
const QUOTE_LIKE =
  /[\u{AB}\u{BB}\u{201C}-\u{201F}\u{2033}\u{2036}\u{275D}\u{275E}\u{301D}-\u{301F}\u{FF02}]/gu;

// A name in quotes that nothing in it can close, and that shows in the order it was written.
function renderQuoted(name: string): string {
  return JSON.stringify(name.replaceAll(QUOTE_LIKE, '"')).replaceAll(
    TURNING,
    (mark) => `U+${(mark.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`,
  );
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
