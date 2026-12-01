import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DefinitionsInForce } from '@heynixie/definitions';
import { createPathSource, runSeed } from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { withWriteTransaction } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import type { LogFields } from '@heynixie/logger';
import type { ToolOutcome, ToolRun } from '@heynixie/tools/definition';
import { buildMockToolContext } from '@heynixie/tools/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { buildSkillReadTool } from '../skill/build-skill-read-tool';
import { loadSkillPin } from '../skill/load-skill-pin';
import { planSkillReload } from '../skill/plan-skill-reload';
import { recordSkillPin } from '../skill/record-skill-pin';
import { recordSkillReload } from '../skill/record-skill-reload';
import type { SkillToolStatus } from './make-skill-showing-reader';
import { makeSkillShowingReader } from './make-skill-showing-reader';
import type { SkillShownTables } from './skill-shown-tables';

interface TestSkill {
  readonly name: string;
  readonly tools: readonly string[];
  readonly body: string;
}

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-skill-showing-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const root = join(directory, 'definitions');

  const writer = await startTestWriter({ dataDir: directory });

  onTestFinished(() => writer.stop());

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const log = { writer, deploymentKey, projections: [] };
  const logged: { event: string; fields: LogFields | undefined }[] = [];
  const inForce: { current: DefinitionsInForce | null } = { current: null };
  const serverIDs: string[] = [];

  const statuses = new Map<string, SkillToolStatus>([
    ['web_fetch', 'known'],
    ['memory_export', 'known'],
    ['ferry.times', 'unlisted'],
  ]);

  const reader = makeSkillShowingReader({
    log,
    logger: (event, fields) => {
      logged.push({ event, fields });
    },
    readInForce: () => inForce.current,
    readSkillList: (run) => run.skills ?? [],
    registry: {
      get serverIDs() {
        return serverIDs;
      },
    },
    pickToolStatus: (name) => statuses.get(name) ?? 'unknown',
  });

  const writeDefinitions = async (skills: readonly TestSkill[]) => {
    await mkdir(join(root, 'skills'), { recursive: true });
    await writeFile(join(root, 'nixie.yaml'), 'format: 2\n');
    await writeFile(join(root, 'persona.md'), '# Persona\n');

    for (const skill of skills) {
      await mkdir(join(root, 'skills', skill.name, 'references'), { recursive: true });
      await writeFile(join(root, 'skills', skill.name, 'references', 'ports.md'), '# Ports\n');

      await writeFile(
        join(root, 'skills', skill.name, 'SKILL.md'),
        [
          '---',
          `name: ${skill.name}`,
          'description: Reads a table.',
          'tools:',
          ...skill.tools.map((tool) => `  - ${tool}`),
          '---',
          skill.body,
        ].join('\n'),
      );
    }

    const seeded = await runSeed({
      tasks: buildTestTaskSeed(),
      log,
      source: createPathSource({ directory: root }),
      buildPolicy: () => ({ rules: [], tools: [] }),
    });

    invariant(seeded.inForce);

    inForce.current = seeded.inForce;

    return seeded.inForce;
  };

  const readPinHashes = async () => {
    const pin = await loadSkillPin(log, 'conversation');

    invariant(pin);

    return {
      skillHashes: pin.map((skill) => skill.skillHash),
      hashOf: (name: string) => {
        const pinned = pin.find((skill) => skill.name === name);

        invariant(pinned);

        return pinned.skillHash;
      },
    };
  };

  const readTool = buildSkillReadTool({
    log,
    clock: createFakeClock({ startMs: 0 }),
    readInForce: () => inForce.current,
    runInForceSeed: () => Promise.resolve(),
    refreshDefinitions: () => Promise.resolve(inForce.current),
    readSkillList: () => ['bird-log', 'tide-tables'],
  });

  return {
    logged,
    serverIDs,
    statuses,
    readSkillsToShow: reader,
    readShownRows: () =>
      writer.db.$extendTables<SkillShownTables>().selectFrom('skill_shown').selectAll().execute(),
    runSkillRead: async (input: Readonly<Record<string, string>>, run: ToolRun) => {
      const outcome: ToolOutcome = await readTool.run(
        { callID: 'call-1', tool: 'skill_read', input, toolUseID: null },
        { callSequence: 1, run },
      );

      invariant(outcome.status === 'ok');

      await withWriteTransaction(writer, (tx) => outcome.writeBeside?.(tx, 7) ?? Promise.resolve());
    },
    writeShown: async (skillHashes: readonly string[], run: ToolRun) => {
      const showing = await reader('web_fetch', run);

      invariant(showing);

      await withWriteTransaction(writer, (tx) =>
        showing.writeShown(tx, { skillHashes, resultSequence: 5 }),
      );
    },
    seed: {
      pinnedSkills: async (skills: readonly TestSkill[]) => {
        const seeded = await writeDefinitions(skills);

        await recordSkillPin(log, {
          thread: 'conversation',
          inForce: seeded,
          list: skills.map((skill) => skill.name),
        });

        return readPinHashes();
      },
      reloadedSkills: async (skills: readonly TestSkill[]) => {
        const seeded = await writeDefinitions(skills);
        const pinned = await loadSkillPin(log, 'conversation');

        invariant(pinned);

        const plan = planSkillReload({
          pinned,
          inForce: seeded,
          list: skills.map((skill) => skill.name),
          name: null,
        });

        await recordSkillReload(log, { thread: 'conversation', inForce: seeded, plan });

        return readPinHashes();
      },
    },
  };
}

test('it shows each unshown skill that names the tool, in name order', async () => {
  const ctx = await setupTest();

  const pin = await ctx.seed.pinnedSkills([
    { name: 'tide-tables', tools: ['web_fetch'], body: '# Tides' },
    { name: 'bird-log', tools: ['mcp__nixie__web_fetch'], body: '# Birds' },
    { name: 'ferry-times', tools: ['memory_export'], body: '# Ferries' },
  ]);

  const showing = await ctx.readSkillsToShow(
    'web_fetch',
    buildMockToolContext({
      run: {
        tools: ['web_fetch'],
        stepRunID: 'step-1@1',
        session: { key: crypto.randomUUID(), invalidatedThrough: 0 },
      },
    }).run,
  );

  expect(showing?.skills).toStrictEqual([
    { name: 'bird-log', skillHash: pin.hashOf('bird-log'), body: '# Birds' },
    { name: 'tide-tables', skillHash: pin.hashOf('tide-tables'), body: '# Tides' },
  ]);
});

test('it leaves out a skill already shown in the context', async () => {
  const ctx = await setupTest();

  const pin = await ctx.seed.pinnedSkills([
    { name: 'tide-tables', tools: ['web_fetch'], body: '# Tides' },
    { name: 'bird-log', tools: ['web_fetch'], body: '# Birds' },
  ]);

  const run = buildMockToolContext({
    run: {
      tools: ['web_fetch'],
      stepRunID: 'step-1@1',
      session: { key: crypto.randomUUID(), invalidatedThrough: 0 },
    },
  }).run;

  await ctx.writeShown([pin.hashOf('bird-log')], run);

  const showing = await ctx.readSkillsToShow('web_fetch', run);

  expect(showing?.skills).toStrictEqual([
    { name: 'tide-tables', skillHash: pin.hashOf('tide-tables'), body: '# Tides' },
  ]);
});

test('it shows a skill again in a new session of the same thread', async () => {
  const ctx = await setupTest();

  const pin = await ctx.seed.pinnedSkills([
    { name: 'tide-tables', tools: ['web_fetch'], body: '# Tides' },
  ]);

  await ctx.writeShown(
    [pin.hashOf('tide-tables')],
    buildMockToolContext({
      run: {
        tools: ['web_fetch'],
        stepRunID: 'step-1@1',
        session: { key: crypto.randomUUID(), invalidatedThrough: 0 },
      },
    }).run,
  );

  const showing = await ctx.readSkillsToShow(
    'web_fetch',
    buildMockToolContext({
      run: {
        tools: ['web_fetch'],
        stepRunID: 'step-1@1',
        session: { key: crypto.randomUUID(), invalidatedThrough: 0 },
      },
    }).run,
  );

  expect(showing?.skills).toStrictEqual([
    { name: 'tide-tables', skillHash: pin.hashOf('tide-tables'), body: '# Tides' },
  ]);
});

test('it shows the new body after a reload moves the pin to a new version', async () => {
  const ctx = await setupTest();

  const pin = await ctx.seed.pinnedSkills([
    { name: 'tide-tables', tools: ['web_fetch'], body: '# Tides' },
  ]);

  const run = buildMockToolContext({
    run: {
      tools: ['web_fetch'],
      stepRunID: 'step-1@1',
      session: { key: crypto.randomUUID(), invalidatedThrough: 0 },
    },
  }).run;

  await ctx.writeShown([pin.hashOf('tide-tables')], run);

  const reloaded = await ctx.seed.reloadedSkills([
    { name: 'tide-tables', tools: ['web_fetch'], body: '# Tides\n\nRead the spring tides too.' },
  ]);

  const showing = await ctx.readSkillsToShow('web_fetch', run);

  expect(showing?.skills).toStrictEqual([
    {
      name: 'tide-tables',
      skillHash: reloaded.hashOf('tide-tables'),
      body: '# Tides\n\nRead the spring tides too.',
    },
  ]);
});

test('it shows nothing and stores no row for a legacy session key', async () => {
  const ctx = await setupTest();

  await ctx.seed.pinnedSkills([{ name: 'tide-tables', tools: ['web_fetch'], body: '# Tides' }]);

  const showing = await ctx.readSkillsToShow(
    'web_fetch',
    buildMockToolContext({
      run: {
        tools: ['web_fetch'],
        stepRunID: 'step-1@1',
        session: { key: 'opening-42', invalidatedThrough: 0 },
      },
    }).run,
  );

  const rows = await ctx.readShownRows();

  expect([showing, rows]).toStrictEqual([null, []]);
});

test("it shows a worker the skill on its own list even after its caller's session was shown it", async () => {
  const ctx = await setupTest();

  const pin = await ctx.seed.pinnedSkills([
    { name: 'tide-tables', tools: ['web_fetch'], body: '# Tides' },
    { name: 'bird-log', tools: ['web_fetch'], body: '# Birds' },
  ]);

  await ctx.writeShown(
    pin.skillHashes,
    buildMockToolContext({
      run: {
        tools: ['web_fetch'],
        stepRunID: 'step-1@1',
        session: { key: crypto.randomUUID(), invalidatedThrough: 0 },
      },
    }).run,
  );

  const showing = await ctx.readSkillsToShow(
    'web_fetch',
    buildMockToolContext({ run: { tools: ['web_fetch'], skills: ['tide-tables'] } }).run,
  );

  expect(showing?.skills).toStrictEqual([
    { name: 'tide-tables', skillHash: pin.hashOf('tide-tables'), body: '# Tides' },
  ]);
});

test.each([
  { label: 'no path', input: { name: 'tide-tables' }, shownCount: 0 },
  { label: 'the path SKILL.md', input: { name: 'tide-tables', path: './SKILL.md' }, shownCount: 0 },
  {
    label: 'another path',
    input: { name: 'tide-tables', path: 'references/ports.md' },
    shownCount: 1,
  },
])(
  'it counts a skill_read with $label as shown only when it read the instructions',
  async (row) => {
    const ctx = await setupTest();

    await ctx.seed.pinnedSkills([
      { name: 'tide-tables', tools: ['web_fetch'], body: '# Tides\n\nSee references/ports.md.' },
    ]);

    const run = buildMockToolContext({
      run: {
        tools: ['web_fetch'],
        stepRunID: 'step-1@1',
        session: { key: crypto.randomUUID(), invalidatedThrough: 0 },
      },
    }).run;

    await ctx.runSkillRead(row.input, run);

    const showing = await ctx.readSkillsToShow('web_fetch', run);

    expect(showing?.skills.map((skill) => skill.name) ?? []).toStrictEqual(
      Array.from({ length: row.shownCount }, () => 'tide-tables'),
    );
  },
);

test('it logs a tools name the registry does not know once per skill version and name', async () => {
  const ctx = await setupTest();

  const pin = await ctx.seed.pinnedSkills([
    { name: 'tide-tables', tools: ['web_fetch', 'web_fecth'], body: '# Tides' },
  ]);

  const run = buildMockToolContext({
    run: {
      tools: ['web_fetch'],
      stepRunID: 'step-1@1',
      session: { key: crypto.randomUUID(), invalidatedThrough: 0 },
    },
  }).run;

  await ctx.readSkillsToShow('web_fetch', run);
  await ctx.readSkillsToShow('memory_export', run);

  expect(ctx.logged).toStrictEqual([
    {
      event: 'skills.tool_unknown',
      fields: { skill: 'tide-tables', skillHash: pin.hashOf('tide-tables'), tool: 'web_fecth' },
    },
  ]);
});

test('it logs a name once its tool leaves the registry, though an earlier call knew it', async () => {
  const ctx = await setupTest();

  ctx.statuses.set('harbour.tides', 'known');

  const pin = await ctx.seed.pinnedSkills([
    { name: 'tide-tables', tools: ['web_fetch', 'harbour.tides'], body: '# Tides' },
  ]);

  const run = buildMockToolContext({
    run: {
      tools: ['web_fetch'],
      stepRunID: 'step-1@1',
      session: { key: crypto.randomUUID(), invalidatedThrough: 0 },
    },
  }).run;

  await ctx.readSkillsToShow('web_fetch', run);

  ctx.statuses.set('harbour.tides', 'unknown');

  await ctx.readSkillsToShow('web_fetch', run);
  await ctx.readSkillsToShow('web_fetch', run);

  expect(ctx.logged).toStrictEqual([
    {
      event: 'skills.tool_unknown',
      fields: { skill: 'tide-tables', skillHash: pin.hashOf('tide-tables'), tool: 'harbour.tides' },
    },
  ]);
});

test('it logs nothing for a name under a configured server that has not listed its tools', async () => {
  const ctx = await setupTest();

  ctx.serverIDs.push('ferry');

  await ctx.seed.pinnedSkills([
    { name: 'tide-tables', tools: ['web_fetch', 'ferry.times'], body: '# Tides' },
  ]);

  await ctx.readSkillsToShow(
    'web_fetch',
    buildMockToolContext({
      run: {
        tools: ['web_fetch'],
        stepRunID: 'step-1@1',
        session: { key: crypto.randomUUID(), invalidatedThrough: 0 },
      },
    }).run,
  );

  expect(ctx.logged).toStrictEqual([]);
});
