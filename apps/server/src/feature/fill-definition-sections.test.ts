import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { definitionSections } from '@heynixie/definitions';
import { startTestDefinitions } from '@heynixie/definitions/test-utils';
import { widgetSkill } from '@heynixie/devices';
import { readCoveringSkills, readTaskSkills, renderSkillCatalog } from '@heynixie/skills';
import invariant from 'tiny-invariant';
import { fillDefinitionSections } from './fill-definition-sections';

function setupTest() {
  onTestFinished(() => {
    definitionSections.set([]);
    definitionSections.setKeptFolders([]);
  });
}

test('it adds the voice folder to the sections of the definitions when the voice section is there', () => {
  setupTest();
  fillDefinitionSections({ voice: {} });

  expect(definitionSections.list().map((section) => section.folder)).toStrictEqual(['voice']);
});

test('it adds the mcp folder to the sections of the definitions when the mcp section is there', () => {
  setupTest();
  fillDefinitionSections({ mcp: {} });

  expect(definitionSections.list().map((section) => section.folder)).toStrictEqual(['mcp']);
});

test('it adds both folders when both sections are there', () => {
  setupTest();
  fillDefinitionSections({ voice: {}, mcp: {} });

  expect(definitionSections.list().map((section) => section.folder)).toStrictEqual([
    'voice',
    'mcp',
  ]);
});

test('it leaves the definitions with no feature folder when no section is there', () => {
  setupTest();
  fillDefinitionSections({ voice: {}, mcp: {} });
  fillDefinitionSections({});

  expect(definitionSections.list()).toStrictEqual([]);
});

test('it keeps the mcp folder a definitions folder when no mcp section is there', () => {
  setupTest();
  fillDefinitionSections({});

  expect(definitionSections.listKeptFolders()).toStrictEqual(['mcp']);
});

test('it leaves module skills out when the conversation omits its skill list', async () => {
  setupTest();
  fillDefinitionSections({ devices: {} });

  const ctx = await startTestDefinitions();
  const omitted = await ctx.seed();

  expect(omitted.inForce?.conversationSkills).toStrictEqual([]);
  expect(omitted.inForce?.skills).toStrictEqual([]);
});

test('it lists the selected module skill in the conversation catalog', async () => {
  setupTest();
  fillDefinitionSections({ devices: {} });

  const ctx = await startTestDefinitions();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 4\nskills: [devices:widgets]\n');

  const seeded = await ctx.seed();

  invariant(seeded.status !== 'refused');

  const inForce = seeded.inForce;

  const skills = await readTaskSkills(ctx.log, { inForce, list: inForce.conversationSkills });

  const catalog = renderSkillCatalog(skills, 1000);

  expect(catalog).toStrictEqual({
    text: expect.stringContaining('devices:widgets:'),
    isCut: false,
  });
});

test.each(['widget.write', 'widget.edit'])('it provides the API on the first %s', async (tool) => {
  setupTest();
  fillDefinitionSections({ devices: {} });

  const ctx = await startTestDefinitions();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 4\nskills: [devices:widgets]\n');

  const seeded = await ctx.seed();

  invariant(seeded.status !== 'refused');

  const inForce = seeded.inForce;
  const query = { inForce, list: inForce.conversationSkills };
  const context = { log: ctx.log, coveredTools: new Map<string, readonly string[]>() };

  const result = await readCoveringSkills(context, query, tool, new Set());

  expect(result).toStrictEqual([
    {
      name: 'devices:widgets',
      skillHash: expect.any(String),
      text: expect.stringContaining('nixie.onInputsChanged(draw)'),
      files: [],
    },
  ]);
});

test.each([
  { tool: 'widget.write', previous: ['devices:widgets'] },
  { tool: 'widget.list', previous: [] },
])('it skips the widget skill for $tool with previous reads $previous', async (row) => {
  setupTest();
  fillDefinitionSections({ devices: {} });

  const ctx = await startTestDefinitions();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 4\nskills: [devices:widgets]\n');

  const seeded = await ctx.seed();

  invariant(seeded.status !== 'refused');

  const inForce = seeded.inForce;
  const query = { inForce, list: inForce.conversationSkills };
  const context = { log: ctx.log, coveredTools: new Map<string, readonly string[]>() };

  const seen = new Set(row.previous);

  const result = await readCoveringSkills(context, query, row.tool, seen);

  expect(result).toStrictEqual([]);
});

test('it lets a task name the widget skill independently of the conversation', async () => {
  setupTest();
  fillDefinitionSections({ devices: {} });

  const ctx = await startTestDefinitions();

  await ctx.writeRepoTask(
    'panel',
    'name: Panel\nbrief: Draw a panel.\nskills: [devices:widgets]\n',
  );

  const enabled = await ctx.seed();

  invariant(enabled.status !== 'refused');

  expect(enabled.inForce.conversationSkills).toStrictEqual([]);
  expect(enabled.inForce.skills.map((skill) => skill.name)).toStrictEqual(['devices:widgets']);
});

test('it accepts both skill lists but drops the module skill after devices turn off', async () => {
  setupTest();
  fillDefinitionSections({ devices: {} });

  const ctx = await startTestDefinitions();

  await ctx.writeRepoTask(
    'panel',
    'name: Panel\nbrief: Draw a panel.\nskills: [devices:widgets]\n',
  );

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 4\nskills: [devices:widgets]\n');

  await ctx.seed();

  fillDefinitionSections({});

  const disabled = await ctx.seed();

  invariant(disabled.status !== 'refused');

  expect(disabled.inForce.conversationSkills).toStrictEqual([]);
  expect(disabled.inForce.skills).toStrictEqual([]);
});

test('it keeps an identical personal copy separate from the module skill', async () => {
  setupTest();
  fillDefinitionSections({ devices: {} });

  const ctx = await startTestDefinitions();

  const folder = join(ctx.root, 'skills', 'widgets');

  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'SKILL.md'), widgetSkill.text);
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 4\nskills: [widgets, devices:widgets]\n');

  const current = await ctx.seed();

  invariant(current.status !== 'refused');

  const list = current.inForce.conversationSkills;

  const skills = await readTaskSkills(ctx.log, { inForce: current.inForce, list });

  expect(skills.map((skill) => skill.name).toSorted()).toStrictEqual([
    'devices:widgets',
    'widgets',
  ]);
});

test('it hides the disabled module skill even when the next seed fails', async () => {
  setupTest();
  fillDefinitionSections({ devices: {} });

  const ctx = await startTestDefinitions();

  const manifest = join(ctx.root, 'nixie.yaml');
  const folder = join(ctx.root, 'skills', 'widgets');

  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'SKILL.md'), widgetSkill.text);
  await writeFile(manifest, 'format: 4\nskills: [widgets, devices:widgets]\n');

  await ctx.seed();

  fillDefinitionSections({});

  await writeFile(manifest, 'format: 4\nskills: [devices:misspelled]\n');

  const refused = await ctx.seed();

  invariant(refused.status === 'refused');

  expect(refused.inForce?.skills.map((skill) => skill.name)).toStrictEqual(['widgets']);
  expect(refused.inForce?.conversationSkills).toStrictEqual(['widgets']);
});
