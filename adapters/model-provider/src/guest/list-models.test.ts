import { expect, test } from 'bun:test';
import { listModels } from './list-models.ts';

test('it lists no OpenRouter model that answers only in a batch', () => {
  const ids = (listModels()['openrouter'] ?? []).map((model) => model.id);

  expect(ids).toContain('deepseek/deepseek-v4.1-flash');
  expect(ids.filter((id) => id.endsWith(':batch'))).toStrictEqual([]);
});

test.each([
  'google/gemini-2.5-pro-preview',
  'inclusionai/ling-3.0-flash',
  'nvidia/nemotron-3-nano-30b-a3b',
  'scaledown/toolcall-fast:free',
  'openrouter/pareto-code',
])('it leaves out %s, which answers nothing on OpenRouter', (id) => {
  const ids = (listModels()['openrouter'] ?? []).map((model) => model.id);

  expect(ids).not.toContain(id);
});
