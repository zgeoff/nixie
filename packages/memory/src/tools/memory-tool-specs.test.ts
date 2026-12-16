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

test('it offers no tool that forgets or undoes, and gives each tool a unique name and a closed input', () => {
  const names = MEMORY_TOOL_SPECS.map((spec) => spec.name);

  expect(MEMORY_TOOL_SPECS.map((spec) => spec.operation)).not.toIncludeAnyMembers([
    'memory.forget',
    'memory.notices',
    'memory.undo',
  ]);

  expect(new Set(names).size).toBe(names.length);

  expect(
    MEMORY_TOOL_SPECS.every((spec) => spec.inputSchema['additionalProperties'] === false),
  ).toBe(true);
});

test('it names the written item as the source of a remember or edit result, and nothing for a refusal', () => {
  const writes = MEMORY_TOOL_SPECS.filter(
    (spec) => spec.operation === 'memory.remember' || spec.operation === 'memory.edit',
  );

  const written = { kind: 'written', itemID: 'item-a', shortID: 'k3v9x0q2ab', version: 2 };
  const refused = { kind: 'refused', code: 'STALE_VERSION', message: 'recall the item first' };

  expect(writes.map((spec) => [spec.sources?.(written), spec.sources?.(refused)])).toStrictEqual([
    [[{ type: 'memory-item', id: 'item-a' }], []],
    [[{ type: 'memory-item', id: 'item-a' }], []],
  ]);
});

test('it names no source for a retire, restore or pin result, which holds no item text', () => {
  const changes = MEMORY_TOOL_SPECS.filter(
    (spec) =>
      spec.operation === 'memory.retire' ||
      spec.operation === 'memory.restore' ||
      spec.operation === 'memory.pin',
  );

  const written = { kind: 'written', itemID: 'item-a', shortID: 'k3v9x0q2ab', version: 3 };

  expect(changes.map((spec) => spec.sources?.(written))).toStrictEqual([[], [], []]);
});

test('it declares the sources of every tool, so no call of its tools counts as untraced', () => {
  expect(MEMORY_TOOL_SPECS.filter((spec) => spec.sources === undefined)).toStrictEqual([]);
});
