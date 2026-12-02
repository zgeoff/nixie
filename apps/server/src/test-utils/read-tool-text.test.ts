import { expect, test } from 'bun:test';
import { featureIDs } from '@heynixie/contract';
import { loadedToolNames } from '@heynixie/tools/groups';
import { collectToolTextFailures } from './collect-tool-text-failures';
import { readToolText } from './read-tool-text';
import { toolTextExemptions } from './tool-text-exemptions';

async function setupTest() {
  const text = await readToolText();

  return { ...text, failures: collectToolTextFailures(text.tools) };
}

test('it has every feature that adds a tool on, so the checks see every tool', async () => {
  const ctx = await setupTest();

  expect(ctx.features.toSorted()).toStrictEqual(
    featureIDs.filter((feature) => feature !== 'spend').toSorted(),
  );
});

test('it finds each tool that a session loads in the tools it checks', async () => {
  const ctx = await setupTest();

  expect(
    [...loadedToolNames].filter((name) => !ctx.tools.some((tool) => tool.name === name)),
  ).toStrictEqual([]);
});

test('it finds no tool text that breaks a rule, beyond the tools in the exemption list', async () => {
  const ctx = await setupTest();

  const unexpected = ctx.failures.filter(
    (failure) =>
      !toolTextExemptions.some(
        (entry) => entry.tool === failure.tool && entry.rule === failure.rule,
      ),
  );

  expect(unexpected.map((failure) => failure.message)).toStrictEqual([]);
});

test('it keeps no tool in the exemption list that has stopped breaking its rule', async () => {
  const ctx = await setupTest();

  const fixed = toolTextExemptions.filter(
    (entry) =>
      !ctx.failures.some((failure) => failure.tool === entry.tool && failure.rule === entry.rule),
  );

  expect(
    fixed.map((entry) => `remove ${entry.tool} (${entry.rule}) from the exemption list`),
  ).toStrictEqual([]);
});

test('it keeps the text of the tools that every session loads within 35,000 characters', async () => {
  const ctx = await setupTest();

  const sizes = ctx.tools
    .filter((tool) => loadedToolNames.has(tool.name))
    .map((tool) => ({
      tool: tool.name,
      chars: tool.description.length + JSON.stringify(tool.input).length,
    }));

  const total = sizes.reduce((sum, size) => sum + size.chars, 0);

  expect({
    total,
    isWithinBudget: total <= 35_000,
    largest: sizes.toSorted((first, second) => second.chars - first.chars).slice(0, 3),
  }).toMatchObject({ isWithinBudget: true });
});
