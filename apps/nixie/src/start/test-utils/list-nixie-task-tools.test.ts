import { expect, test } from 'bun:test';
import { buildShedFeature } from './build-shed-feature.ts';
import { listNixieTaskTools } from './list-nixie-task-tools.ts';

test("it lists an added tool after the distribution's own when its row names tasks", () => {
  const own = listNixieTaskTools();

  const tools = listNixieTaskTools(() => ({
    features: [buildShedFeature()],
    rows: { 'shed.open': ['tasks'] },
  }));

  expect(tools).toStrictEqual([...own, { name: 'shed_open', operation: 'shed.open' }]);
});

test('it leaves out an added tool whose row names only the conversation', () => {
  const own = listNixieTaskTools();

  const tools = listNixieTaskTools(() => ({
    features: [buildShedFeature()],
    rows: { 'shed.open': ['conversation'] },
  }));

  expect(tools).toStrictEqual([...own]);
});
