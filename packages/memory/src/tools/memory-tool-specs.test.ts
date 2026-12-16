import { expect, test } from 'bun:test';
import { MEMORY_TOOL_SPECS } from './memory-tool-specs.ts';

test('it names each recalled item as a source of a recall result, and nothing for a refusal', () => {
  const recall = MEMORY_TOOL_SPECS.find((spec) => spec.operation === 'memory.recall');

  const sources = recall?.sources?.({
    kind: 'recalled',
    items: [{ itemID: 'item-a' }, { itemID: 'item-b' }],
    missing: [],
  });

  const refused = recall?.sources?.({ kind: 'refused', code: 'NOT_FOUND', message: 'no item' });

  expect(sources).toStrictEqual([
    { type: 'memory-item', id: 'item-a' },
    { type: 'memory-item', id: 'item-b' },
  ]);

  expect(refused).toStrictEqual([]);
});

test('it offers no tool that forgets, and gives each tool a unique name and a closed input', () => {
  const names = MEMORY_TOOL_SPECS.map((spec) => spec.name);

  expect(MEMORY_TOOL_SPECS.map((spec) => spec.operation)).not.toContain('memory.forget');
  expect(new Set(names).size).toBe(names.length);

  expect(
    MEMORY_TOOL_SPECS.every((spec) => spec.inputSchema['additionalProperties'] === false),
  ).toBe(true);
});
