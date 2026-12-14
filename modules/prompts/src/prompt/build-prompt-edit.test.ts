import { expect, test } from 'bun:test';
import { buildPromptEdit } from './build-prompt-edit';

test('it changes one part and keeps the other overrides', () => {
  expect(
    buildPromptEdit(
      {
        id: 'compaction',
        part: 'instruction',
        changes: [{ find: 'short', replace: 'clear' }],
        append: ' today',
      },
      {
        parts: { instruction: 'Keep it short', safety: 'Stay focused.' },
        template: '{{ parts.instruction }}',
      },
    ),
  ).toStrictEqual({
    id: 'compaction',
    entry: {
      instruction: 'prompts/compaction/instruction.md',
      safety: 'prompts/compaction/safety.md',
      _template: '{{ parts.instruction }}',
    },
    files: [
      { path: 'prompts/compaction/instruction.md', text: 'Keep it clear today' },
      { path: 'prompts/compaction/safety.md', text: 'Stay focused.' },
    ],
  });
});

test('it resets the last override to the built-in prompt', () => {
  expect(
    buildPromptEdit(
      { id: 'compaction', part: 'instruction', reset: true },
      { parts: { instruction: 'Write briefly.' }, template: null },
    ),
  ).toStrictEqual({ id: 'compaction', entry: {}, files: [] });
});

test('it edits the built-in template when there is no override', () => {
  expect(
    buildPromptEdit({ id: 'compaction', part: '_template', append: '\nFin.' }, undefined),
  ).toStrictEqual({
    id: 'compaction',
    entry: { _template: '{{ parts.instruction }}\n{{ parts.safety }}\nFin.' },
    files: [],
  });
});

test.each([
  { part: 'other', body: 'More.' },
  { part: 'safety', reset: true },
  { part: 'instruction', reset: true, body: 'More.' },
  { part: 'instruction', body: 'More.', append: ' text' },
  { part: 'instruction' },
  { part: 'instruction', changes: [{ find: 'turnip', replace: 'bean' }] },
  { part: 'instruction', changes: [{ find: 'o', replace: 'a' }] },
])('it refuses an invalid edit %j', (edit) => {
  expect(
    buildPromptEdit(
      { id: 'compaction', ...edit },
      { parts: { instruction: 'Book' }, template: null },
    ),
  ).toMatchObject({ status: 'error' });
});

test('it resets the layout without resetting any part', () => {
  expect(
    buildPromptEdit(
      { id: 'compaction', part: '_template', reset: true },
      { parts: { instruction: 'Keep links.' }, template: '{{ parts.instruction }}' },
    ),
  ).toStrictEqual({
    id: 'compaction',
    entry: { instruction: 'prompts/compaction/instruction.md' },
    files: [{ path: 'prompts/compaction/instruction.md', text: 'Keep links.' }],
  });
});

test('it appends to the shared persona', () => {
  expect(
    buildPromptEdit({ id: 'persona', append: ' Keep dates.' }, undefined, 'Be brief.'),
  ).toStrictEqual({
    id: 'persona',
    entry: {},
    files: [{ path: 'persona.md', text: 'Be brief. Keep dates.' }],
  });
});

test('it refuses to reset the persona because it has no built-in text', () => {
  expect(buildPromptEdit({ id: 'persona', reset: true }, undefined, 'Be brief.')).toMatchObject({
    status: 'error',
  });
});
