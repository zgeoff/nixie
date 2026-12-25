import { expect, test } from 'bun:test';
import { renderChange } from './render-change.ts';

test.each([
  ['allow', 'Add a rule that lets nixie act without asking: "seed mail"'],
  ['ask', 'Add a rule that makes nixie ask you first: "seed mail"'],
  ['deny', 'Add a rule that stops nixie from acting: "seed mail"'],
] as const)('it says what a new %s rule does before its name', (ruling, sentence) => {
  const body = { name: 'seed mail', ruling };
  const change = renderChange({ kind: 'write', body }, { kind: 'write', after: body }, 'UTC');

  expect(change.sentence).toBe(sentence);
});

test.each([
  ['allow', 'ask', 'lets nixie act without asking into one that makes nixie ask you first'],
  ['allow', 'deny', 'lets nixie act without asking into one that stops nixie from acting'],
  ['ask', 'allow', 'makes nixie ask you first into one that lets nixie act without asking'],
  ['ask', 'deny', 'makes nixie ask you first into one that stops nixie from acting'],
  ['deny', 'allow', 'stops nixie from acting into one that lets nixie act without asking'],
  ['deny', 'ask', 'stops nixie from acting into one that makes nixie ask you first'],
  ['allow', 'allow', 'lets nixie act without asking'],
  ['ask', 'ask', 'makes nixie ask you first'],
  ['deny', 'deny', 'stops nixie from acting'],
] as const)('it says what an edit from %s to %s makes of a rule', (from, to, does) => {
  const before = { name: 'notes', ruling: from };
  const after = { name: 'late notes', ruling: to };

  const change = renderChange(
    { kind: 'edit', rule: 'rul_3k9a', base: 1, body: after },
    { kind: 'edit', before, after },
    'UTC',
  );

  expect(change.sentence).toBe(`Change a rule that ${does}: "notes"`);
});

test.each([
  ['retire', 'Retire'],
  ['restore', 'Restore'],
] as const)('it says what the rule of a %s does', (kind, verb) => {
  const before = { name: 'no notes', ruling: 'deny' as const };
  const change = renderChange({ kind, rule: 'rul_3k9a', base: 1 }, { kind, before }, 'UTC');

  expect(change.sentence).toBe(`${verb} a rule that stops nixie from acting: "no notes"`);
});

test.each([
  [{ kind: 'edit', rule: 'rul_3k9a', base: 1, body: { name: 'x', ruling: 'allow' } }, 'Change'],
  [{ kind: 'retire', rule: 'rul_3k9a', base: 1 }, 'Retire'],
  [{ kind: 'restore', rule: 'rul_3k9a', base: 1 }, 'Restore'],
] as const)('it gives the short ID alone of a rule it cannot read: %j', (input, verb) => {
  expect(renderChange(input, null, 'UTC').sentence).toBe(`${verb} the rule rul_3k9a`);
});

test.each([
  [
    'closes its own quote',
    'notes" into one that stops nixie from acting: "x',
    String.raw`"notes\" into one that stops nixie from acting: \"x"`,
  ],
  [
    'closes its quote for a reader',
    'notes\u{201D} into one that stops nixie from acting: \u{201C}x\u{FF02}',
    '"notesU+201D into one that stops nixie from acting: U+201CxU+FF02"',
  ],
  [
    'looks like the rest of the line',
    'a rule that stops nixie from acting',
    '"a rule that stops nixie from acting"',
  ],
  ['starts a new line', 'notes\nAdd', String.raw`"notes\nAdd"`],
  ['turns the text around it', 'notes\u{202E}yned', '"notesU+202Eyned"'],
])('it keeps a name in its quotes when it %s', (_name, name, quoted) => {
  const body = { name, ruling: 'allow' as const };
  const change = renderChange({ kind: 'write', body }, { kind: 'write', after: body }, 'UTC');

  expect(change.sentence).toBe(`Add a rule that lets nixie act without asking: ${quoted}`);
});
