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

test('it reads the tools that only a definitions export adds', async () => {
  const ctx = await setupTest();

  expect(ctx.tools.map((tool) => tool.name)).toIncludeAllMembers(['prompt.write', 'skill.vendor']);
});

test('it finds no tool text that breaks a rule, beyond the fields in the exemption list', async () => {
  const ctx = await setupTest();

  const exempt = new Set(
    toolTextExemptions.map((entry) => `${entry.tool} ${entry.rule} ${entry.path}`),
  );

  const unexpected = ctx.failures.filter(
    (failure) => !exempt.has(`${failure.tool} ${failure.rule} ${failure.path}`),
  );

  expect(unexpected.map((failure) => failure.message)).toStrictEqual([]);
});

test('it keeps no entry in the exemption list that has stopped breaking its rule', async () => {
  const ctx = await setupTest();

  const failing = new Set(
    ctx.failures.map((failure) => `${failure.tool} ${failure.rule} ${failure.path}`),
  );

  const fixed = toolTextExemptions.filter(
    (entry) => !failing.has(`${entry.tool} ${entry.rule} ${entry.path}`),
  );

  expect(
    fixed.map(
      (entry) => `remove ${entry.tool} ${entry.path} (${entry.rule}) from the exemption list`,
    ),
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
