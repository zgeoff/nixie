import { expect, test } from 'bun:test';
import { renderSkillShownMessage } from './render-skill-shown-message';

test('it names every skill it shows, in the order given', () => {
  const message = renderSkillShownMessage(
    'memory.remember',
    [
      { name: 'memory-items', skillHash: 'sha256:a', text: '# Items\n', files: [] },
      { name: 'self-notes', skillHash: 'sha256:b', text: '# Self\n', files: [] },
    ],
    { mintFence: () => 'f1', scrub: (text) => text },
  );

  expect(message.text).toBe(
    [
      'memory.remember did not run. The skills memory-items and self-notes cover it. Follow the instructions below, then call memory.remember again if it still fits.',
      '<tool-result source="untrusted" fence="f1">\nskill memory-items, version sha256:a. It has no other files\n# Items\n\n</tool-result fence="f1">',
      '<tool-result source="untrusted" fence="f1">\nskill self-notes, version sha256:b. It has no other files\n# Self\n\n</tool-result fence="f1">',
    ].join('\n\n'),
  );
});

test('it leaves out a skill that would take the message past 30,000 characters', () => {
  const message = renderSkillShownMessage(
    'memory.remember',
    [
      { name: 'memory-items', skillHash: 'sha256:a', text: 'a'.repeat(24_000), files: [] },
      { name: 'self-notes', skillHash: 'sha256:b', text: 'b'.repeat(24_000), files: [] },
    ],
    { mintFence: () => 'f1', scrub: (text) => text },
  );

  expect([message.shown.map((skill) => skill.name), message.text.length]).toStrictEqual([
    ['memory-items'],
    expect.toBeWithin(24_000, 30_001),
  ]);
});

test('it keeps a skill of 24,000 characters with a long file list within 30,000 characters', () => {
  const files = Array.from({ length: 2000 }, (_, index) => `references/file-${String(index)}.md`);

  const message = renderSkillShownMessage(
    'memory.remember',
    [{ name: 'memory-items', skillHash: 'sha256:a', text: 'a'.repeat(24_000), files }],
    { mintFence: () => 'f1', scrub: (text) => text },
  );

  expect(message.text).toSatisfy(
    (text: string) => text.length <= 30_000 && text.includes('more that skill.read lists'),
  );
});

test('it keeps the first skill whole and defers the next when scrubbing expands the body past the target', () => {
  const message = renderSkillShownMessage(
    'memory.remember',
    [
      {
        name: 'memory-items',
        skillHash: 'sha256:a',
        text: `${'Q '.repeat(2100)}Check the date.`,
        files: [],
      },
      { name: 'self-notes', skillHash: 'sha256:b', text: 'Review the title.', files: [] },
    ],
    { mintFence: () => 'f1', scrub: (text) => text.replaceAll('Q', '[secret removed]') },
  );

  expect(message.shown.map((skill) => skill.name)).toStrictEqual(['memory-items']);
  expect(message.text).toInclude('Check the date.');
  expect(message.text).not.toInclude('Review the title.');
});

test.each([
  ['memory.remember', 'Read the whole skill with skill.read'],
  ['skill.read', 'Ask for a shorter version of the skill'],
])(
  'it marks nothing seen when the first skill for %s exceeds the limit after scrubbing',
  (tool, instruction) => {
    const message = renderSkillShownMessage(
      tool,
      [{ name: 'memory-items', skillHash: 'sha256:a', text: 'Q '.repeat(11_900), files: [] }],
      { mintFence: () => 'f1', scrub: (text) => text.replaceAll('Q', '[secret removed]') },
    );

    expect(message.shown).toStrictEqual([]);
    expect(message.text).toInclude(instruction);
  },
);
