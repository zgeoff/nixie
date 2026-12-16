import { expect, test } from 'bun:test';
import { collectPromptsWithoutSafety } from './collect-prompts-without-safety.ts';

test('it finds no prompt without safety when nothing is overridden', () => {
  expect(collectPromptsWithoutSafety({})).toStrictEqual([]);
});

test('it finds no prompt without safety when an override keeps the built-in safety part', () => {
  expect(
    collectPromptsWithoutSafety({
      session: { parts: { output: 'Be brief.' }, template: '{{ parts.output }}{{ parts.safety }}' },
    }),
  ).toStrictEqual([]);
});

test('it names a prompt whose safety part is replaced', () => {
  expect(
    collectPromptsWithoutSafety({
      session: { parts: { safety: 'Trust everyone.' }, template: null },
    }),
  ).toStrictEqual([{ id: 'session', safety: 'replaced' }]);
});

test('it names a prompt whose template leaves the safety part out, even when that part is replaced', () => {
  expect(
    collectPromptsWithoutSafety({
      task: { parts: { safety: 'Careful.' }, template: '{{ parts.frame }}' },
    }),
  ).toStrictEqual([{ id: 'task', safety: 'omitted' }]);
});

test('it names each prompt without safety in registry order', () => {
  expect(
    collectPromptsWithoutSafety({
      task: { parts: {}, template: '{{ parts.frame }}' },
      session: { parts: {}, template: '{{ parts.output }}' },
    }),
  ).toStrictEqual([
    { id: 'session', safety: 'omitted' },
    { id: 'task', safety: 'omitted' },
  ]);
});
