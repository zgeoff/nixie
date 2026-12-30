import { expect, test } from 'bun:test';
import { renderChange } from './render-change.ts';

test('it opens a new rule with what it does, and keeps its name to a field', () => {
  const body = { name: 'seed mail', ruling: 'allow' as const, effects: ['mail.send'] };

  const change = renderChange(
    { kind: 'write', body },
    { kind: 'write', after: body },
    { zone: 'UTC', names: new Map(), heldNoteBy: 'you', callers: { agents: [], system: [] } },
  );

  expect(change).toStrictEqual({
    sentence: 'Add this rule: Allow mail.send.',
    fields: [{ label: 'Name', value: '"seed mail"' }],
    approveLabel: 'Apply the rule change',
  });
});

test('it opens an edit with the rule as it would be, and shows both names and both rules', () => {
  const before = {
    name: 'notes',
    ruling: 'ask' as const,
    effects: ['notebook.write'],
    condition: 'now.getHours("UTC") < 9',
    note: 'early',
  };

  const after = {
    name: 'late notes',
    ruling: 'deny' as const,
    effects: ['notebook.write'],
    condition: 'now.getHours("UTC") > 21',
    note: 'late at night',
  };

  const change = renderChange(
    { kind: 'edit', rule: 'rul_3k9a', base: 1, body: after },
    { kind: 'edit', before, after },
    { zone: 'UTC', names: new Map(), heldNoteBy: 'you', callers: { agents: [], system: [] } },
  );

  expect(change).toStrictEqual({
    sentence: 'Change this rule to: Deny notebook.write, when its condition holds.',
    fields: [
      { label: 'Name', value: '"notes"' },
      { label: 'Before', value: 'Ask before notebook.write, when its condition holds.' },
      { label: 'Before condition', value: 'the hour in UTC is before 9' },
      { label: 'Before condition as written', value: 'now.getHours("UTC") < 9' },
      { label: 'Before note by you', value: 'early' },
      { label: 'New name', value: '"late notes"' },
      { label: 'After', value: 'Deny notebook.write, when its condition holds.' },
      { label: 'After condition', value: 'the hour in UTC is after 21' },
      { label: 'After condition as written', value: 'now.getHours("UTC") > 21' },
      { label: 'After note by nixie', value: 'late at night' },
    ],
    approveLabel: 'Apply the rule change',
  });
});

test.each([
  ['retire', 'Retire'],
  ['restore', 'Restore'],
] as const)('it opens a %s with the rule in words, and says who wrote its note', (kind, verb) => {
  const before = { name: 'no notes', ruling: 'deny' as const, note: 'for now' };

  const change = renderChange(
    { kind, rule: 'rul_3k9a', base: 1 },
    { kind, before },
    { zone: 'UTC', names: new Map(), heldNoteBy: 'nixie', callers: { agents: [], system: [] } },
  );

  expect(change).toStrictEqual({
    sentence: `${verb} this rule: Deny any action.`,
    fields: [
      { label: 'Name', value: '"no notes"' },
      { label: 'Rule note by nixie', value: 'for now' },
    ],
    approveLabel: 'Apply the rule change',
  });
});

test.each([
  [
    { kind: 'edit', rule: 'rul_3k9a', base: 1, body: { name: 'x', ruling: 'allow' } },
    'Change the rule rul_3k9a to: Allow any action.',
  ],
  [{ kind: 'retire', rule: 'rul_3k9a', base: 1 }, 'Retire the rule rul_3k9a'],
  [{ kind: 'restore', rule: 'rul_3k9a', base: 1 }, 'Restore the rule rul_3k9a'],
] as const)('it gives the short ID of a rule it cannot read: %j', (input, sentence) => {
  expect(
    renderChange(input, null, {
      zone: 'UTC',
      names: new Map(),
      heldNoteBy: 'you',
      callers: { agents: [], system: [] },
    }).sentence,
  ).toBe(sentence);
});

test.each([
  [
    'closes its own quote',
    'notes" Deny any action. "x',
    String.raw`"notes\" Deny any action. \"x"`,
  ],
  [
    'closes its quote for a reader',
    'notes\u{201D} Deny any action. \u{201C}x\u{FF02}',
    '"notesU+201D Deny any action. U+201CxU+FF02"',
  ],
  ['looks like a rule', 'Deny any action.', '"Deny any action."'],
  ['starts a new line', 'notes\nAdd', String.raw`"notes\nAdd"`],
  ['turns the text around it', 'notes\u{202E}yned', '"notesU+202Eyned"'],
])('it keeps a name in its quotes and out of the sentence when it %s', (_name, name, quoted) => {
  const body = { name, ruling: 'allow' as const };

  const change = renderChange(
    { kind: 'write', body },
    { kind: 'write', after: body },
    { zone: 'UTC', names: new Map(), heldNoteBy: 'you', callers: { agents: [], system: [] } },
  );

  expect({ sentence: change.sentence, fields: change.fields }).toStrictEqual({
    sentence: 'Add this rule: Allow any action.',
    fields: [{ label: 'Name', value: quoted }],
  });
});
