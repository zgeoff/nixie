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
    fillDefinitionSections({});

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

test('it offers the widget API only to a conversation that lists it and covers both draft tools once', async () => {
  setupTest();
  fillDefinitionSections({ devices: {} });

  const ctx = await startTestDefinitions();
  const omitted = await ctx.seed();

  expect(omitted.inForce?.conversationSkills).toStrictEqual([]);
  expect(omitted.inForce?.skills).toStrictEqual([]);

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 4\nskills: [devices:widgets]\n');

  const seeded = await ctx.seed();

  invariant(seeded.status !== 'refused');

  const inForce = seeded.inForce;
  const query = { inForce, list: inForce.conversationSkills };

  const skills = await readTaskSkills(ctx.log, query);

  const context = { log: ctx.log, coveredTools: new Map<string, readonly string[]>() };

  expect(query.list).toStrictEqual(['devices:widgets']);
  expect(renderSkillCatalog(skills, 1000).text).toContain('devices:widgets:');

  const unlisted = await readTaskSkills(ctx.log, { inForce, list: [] });

  expect(unlisted).toStrictEqual([]);

  for (const tool of ['widget.write', 'widget.edit']) {
    const first = await readCoveringSkills(context, query, tool, new Set());
    const again = await readCoveringSkills(context, query, tool, new Set(query.list));

    expect(first).toStrictEqual([
      {
        name: 'devices:widgets',
        skillHash: expect.any(String),
        text: expect.stringContaining('nixie.onInputsChanged(draw)'),
        files: [],
      },
    ]);

    expect(again).toStrictEqual([]);
  }

  const other = await readCoveringSkills(context, query, 'widget.list', new Set());

  expect(other).toStrictEqual([]);
});

test('it lets a task name the widget skill independently and drops it when devices turn off', async () => {
  setupTest();
  fillDefinitionSections({ devices: {} });

  const ctx = await startTestDefinitions();

  await ctx.writeRepoTask(
    'panel',
    'name: Panel\nbrief: Draw a panel.\nskills: [devices:widgets]\n',
  );

  const enabled = await ctx.seed();

  invariant(enabled.status !== 'refused');

  const list = ['devices:widgets'];

  const skills = await readTaskSkills(ctx.log, { inForce: enabled.inForce, list });

  expect(enabled.inForce.conversationSkills).toStrictEqual([]);
  expect(skills.map((skill) => skill.name)).toStrictEqual(list);

  fillDefinitionSections({});

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 4\nskills: [devices:widgets]\n');

  const disabled = await ctx.seed();

  invariant(disabled.status !== 'refused');

  expect(disabled.inForce.conversationSkills).toStrictEqual([]);

  const absent = await readTaskSkills(ctx.log, { inForce: disabled.inForce, list });

  expect(absent).toStrictEqual([]);
});

test('it keeps an identical personal copy separate and hides the module when the next seed fails', async () => {
  setupTest();
  fillDefinitionSections({ devices: {} });

  const ctx = await startTestDefinitions();

  const manifest = join(ctx.root, 'nixie.yaml');
  const folder = join(ctx.root, 'skills', 'widgets');

  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'SKILL.md'), widgetSkill.text);
  await writeFile(manifest, 'format: 4\nskills: [widgets, devices:widgets]\n');

  const current = await ctx.seed();

  invariant(current.status !== 'refused');

  const list = current.inForce.conversationSkills;

  const skills = await readTaskSkills(ctx.log, { inForce: current.inForce, list });

  expect(skills.map((skill) => skill.name).toSorted()).toStrictEqual([
    'devices:widgets',
    'widgets',
  ]);

  fillDefinitionSections({});

  await writeFile(manifest, 'format: 4\nskills: [devices:misspelled]\n');

  const refused = await ctx.seed();

  invariant(refused.status === 'refused');

  const kept = await readTaskSkills(ctx.log, { inForce: refused.inForce, list });

  expect(kept.map((skill) => skill.name)).toStrictEqual(['widgets']);
});
