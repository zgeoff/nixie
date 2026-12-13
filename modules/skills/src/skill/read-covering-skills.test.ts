import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPathSource, runSeed } from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { startTestWriter } from '@heynixie/log/test-utils';
import invariant from 'tiny-invariant';
import { readCoveringSkills } from './read-covering-skills';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-covered-skills-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const root = join(directory, 'definitions');

  const writer = await startTestWriter({ dataDir: directory });

  stack.defer(() => writer.stop());

  await mkdir(join(root, 'skills'), { recursive: true });

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  return {
    root,
    log: { writer, deploymentKey, projections: [] },
    source: createPathSource({ directory: root }),
  };
}

test.each([
  {
    label: 'already shown in this context',
    seen: ['tide-tables'],
    list: ['tide-tables'],
    show: false,
  },
  { label: 'unseen in a fresh context', seen: [], list: ['tide-tables'], show: true },
  { label: 'outside the task list', seen: [], list: [], show: false },
])('it selects the right instructions after an edit when the skill is $label', async (row) => {
  const ctx = await setupTest();

  await mkdir(join(ctx.root, 'skills', 'tide-tables'));
  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  const file = join(ctx.root, 'skills', 'tide-tables', 'SKILL.md');

  const header =
    '---\nname: tide-tables\ndescription: Reads a tide table.\ncovered-tools: [web.fetch]\n---\n';

  const context = { log: ctx.log, coveredTools: new Map<string, readonly string[]>() };

  await writeFile(file, `${header}Check the tide.\n`);

  const first = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  await readCoveringSkills(
    context,
    { inForce: first.inForce, list: ['tide-tables'] },
    'web.fetch',
    new Set(),
  );

  await writeFile(file, `${header}Check the tide and wind.\n`);

  const second = await runSeed({
    tasks: buildTestTaskSeed(),
    log: ctx.log,
    source: ctx.source,
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  const current = second.inForce?.skills[0];

  invariant(current);

  const shown = await readCoveringSkills(
    context,
    { inForce: second.inForce, list: row.list },
    'web.fetch',
    new Set(row.seen),
  );

  const expected = row.show
    ? [
        {
          name: 'tide-tables',
          skillHash: current.skillHash,
          text: 'Check the tide and wind.\n',
          files: [],
        },
      ]
    : [];

  expect(shown).toStrictEqual(expected);
});
