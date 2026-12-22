import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadSkillVersions, readWrittenSkills, runInForceSeed } from '@heynixie/definitions';
import { startTestDefinitions } from '@heynixie/definitions/test-utils';
import type { JSONObject } from '@heynixie/log/records';
import { readRecords, withWriteTransaction } from '@heynixie/log/records';
import type { ToolRun } from '@heynixie/tools/definition';
import invariant from 'tiny-invariant';
import type { SkillToolsContext } from '../types';
import { buildSkillRetireTool } from './build-skill-retire-tool';
import { buildSkillWriteTool } from './build-skill-write-tool';
import { writeSkillProposalDecision } from './write-skill-proposal-decision';
import { writeWrittenSkillResolution } from './write-written-skill-resolution';

async function setupTest() {
  const host = await startTestDefinitions();
  const initial = await host.seed();

  let inForce = initial.inForce;

  const context: SkillToolsContext = {
    log: host.log,
    clock: host.clock,
    readInForce: () => inForce,
    readSkillList: () => inForce?.conversationSkills ?? [],
    runInForceSeed: async () => {
      const seeded = await runInForceSeed(host.context.inForceSeed);

      inForce = seeded.inForce;
    },
  };

  const run: ToolRun = {
    thread: 'conversation',
    tools: [],
    model: { model: 'test-model', profile: 'standard' },
    runID: 'practice',
  };

  const retire = buildSkillRetireTool(context);
  const resolve = retire.resolveInput;

  invariant(resolve);

  const apply = (input: JSONObject, caller = run) =>
    retire.run(
      { callID: 'change', tool: retire.name, input, toolUseID: null },
      { callSequence: 2, run: caller },
    );

  return {
    ...host,
    run,
    context,
    apply,
    resolve: (input: JSONObject, caller = run) => resolve(input, { run: caller }),
    change: async (input: JSONObject) => {
      const prepared = await resolve(input, { run });

      invariant(prepared.status === 'ok');

      return apply(prepared.input);
    },
    write: (name: string, text: string) =>
      buildSkillWriteTool(context).run(
        {
          callID: 'draft',
          tool: 'skill.write',
          input: { name, files: [{ path: 'SKILL.md', text }] },
          toolUseID: null,
        },
        { callSequence: 1, run },
      ),
  };
}

test('it removes a written skill from the catalog and retains its version and retirement record', async () => {
  const ctx = await setupTest();

  const text =
    '---\nname: stitch-count\ndescription: Count stitches in a pattern.\n---\nCount twice.\n';

  await ctx.write('stitch-count', text);

  const [written] = await readWrittenSkills(ctx.writer.db);

  invariant(written);

  const result = await ctx.change({ name: 'stitch-count' });

  expect(result).toStrictEqual({ status: 'ok', result: { name: 'stitch-count', retired: true } });
  expect(ctx.context.readInForce()?.conversationSkills).toStrictEqual([]);
  expect(ctx.context.readInForce()?.skills).toStrictEqual([]);

  const versions = await loadSkillVersions(ctx.writer.db, [written.skillHash]);

  expect(versions.get(written.skillHash)?.files.get('SKILL.md')).toBe(text);

  const events = await readRecords(ctx.log, { afterSequence: 0, kinds: ['skills.retired'] });

  expect(events.map((entry) => entry.record.payload)).toStrictEqual([
    {
      name: 'stitch-count',
      approvalID: written.approvalID,
      skillHash: written.skillHash,
      callID: 'change',
    },
  ]);
});

test('it restores the last skill the assistant retired as a new write of the same version', async () => {
  const ctx = await setupTest();

  await ctx.write('hedge-care', '---\nname: hedge-care\ndescription: Trim a hedge.\n---\n');

  const [original] = await readWrittenSkills(ctx.writer.db);

  invariant(original);

  await ctx.change({ name: 'hedge-care', retired: true });

  const result = await ctx.change({ name: 'hedge-care', retired: false });

  expect(result).toStrictEqual({ status: 'ok', result: { name: 'hedge-care', retired: false } });
  expect(ctx.context.readInForce()?.conversationSkills).toStrictEqual(['hedge-care']);

  const [restored] = await readWrittenSkills(ctx.writer.db);

  expect(restored?.skillHash).toBe(original.skillHash);
  expect(restored?.approvalID).not.toBe(original.approvalID);
});

test('it refuses retirement of a supplied skill even after the assistant edits it', async () => {
  const ctx = await setupTest();

  const folder = join(ctx.root, 'skills', 'seed-count');

  await mkdir(folder, { recursive: true });

  const text = '---\nname: seed-count\ndescription: Count seeds.\n---\n';

  await writeFile(join(folder, 'SKILL.md'), text);

  await ctx.seed();
  await ctx.context.runInForceSeed();

  const write = await ctx.write('seed-count', `${text}Count in batches.\n`);

  invariant(write.status === 'ok');

  const result = await ctx.resolve({ name: 'seed-count' });

  expect(result).toMatchObject({
    status: 'error',
    message: expect.stringContaining('wrote yourself'),
  });
});

test('it refuses to restore a skill the user chose to undo', async () => {
  const ctx = await setupTest();

  await ctx.write('ink-log', '---\nname: ink-log\ndescription: Record pen refills.\n---\n');

  const [original] = await readWrittenSkills(ctx.writer.db);

  invariant(original);

  await writeWrittenSkillResolution(
    {
      log: ctx.log,
      clock: ctx.clock,
      runInForceSeed: ctx.context.runInForceSeed,
      definitions: ctx.tasks.definitions,
    },
    { approvalID: original.approvalID, keep: 'definitions' },
  );

  const result = await ctx.resolve({ name: 'ink-log', retired: false });

  expect(result).toMatchObject({
    status: 'error',
    message: expect.stringContaining('you retired'),
  });
});

test('it refuses a retirement approved after a later write even if the skill still has the same name', async () => {
  const ctx = await setupTest();

  const text = '---\nname: stain-chart\ndescription: Match paint samples.\n---\n';

  await ctx.write('stain-chart', text);

  const prepared = await ctx.resolve({ name: 'stain-chart' });

  invariant(prepared.status === 'ok');

  await ctx.write('stain-chart', `${text}Check daylight.\n`);

  const result = await ctx.apply(prepared.input);

  expect(result).toMatchObject({ status: 'error', message: expect.stringContaining('changed') });
  expect(ctx.context.readInForce()?.conversationSkills).toStrictEqual(['stain-chart']);
});

test('it refuses to restore over a new source skill of the same name', async () => {
  const ctx = await setupTest();

  await ctx.write('jar-label', '---\nname: jar-label\ndescription: Label a jar.\n---\n');
  await ctx.change({ name: 'jar-label' });

  const prepared = await ctx.resolve({ name: 'jar-label', retired: false });

  invariant(prepared.status === 'ok');

  const folder = join(ctx.root, 'skills', 'jar-label');

  await mkdir(folder, { recursive: true });

  await writeFile(
    join(folder, 'SKILL.md'),
    '---\nname: jar-label\ndescription: Read a jar label.\n---\n',
  );

  await ctx.seed();

  const result = await ctx.apply(prepared.input);

  expect(result).toMatchObject({ status: 'error', message: expect.stringContaining('changed') });

  const written = await readWrittenSkills(ctx.writer.db);

  expect(written).toStrictEqual([]);
});

test('it refuses a skill outside the task list before asking for approval', async () => {
  const ctx = await setupTest();

  await ctx.write('sort-cards', '---\nname: sort-cards\ndescription: Sort cards.\n---\n');

  const result = await ctx.resolve({ name: 'sort-cards' }, { ...ctx.run, skills: [] });

  expect(result).toMatchObject({ status: 'error' });
});

test('it refuses retirement when the user supplied the approved text', async () => {
  const ctx = await setupTest();

  const text = '---\nname: paper-cut\ndescription: Cut paper.\n---\n';

  await withWriteTransaction(ctx.writer, (tx) =>
    writeSkillProposalDecision(
      tx,
      ctx.tasks,
      {
        thread: 'conversation',
        proposedAt: 1,
        outcome: null,
        proposal: {
          proposalID: 'dg1js7amwn',
          name: 'paper-cut',
          skillHash: 'sha256:proposed',
          baseHash: null,
          files: [{ path: 'SKILL.md', text }],
          untypedToken: null,
          provenance: { runID: 'draft', callID: 'sample', profile: 'standard' },
        },
      },
      {
        answer: 'approve',
        proposalID: 'dg1js7amwn',
        skillHash: 'sha256:proposed',
        files: [{ path: 'SKILL.md', text: text.concat('Cut in parallel lines.\n') }],
      },
    ),
  );

  await ctx.context.runInForceSeed();

  const result = await ctx.resolve({ name: 'paper-cut' });

  expect(result).toMatchObject({ status: 'error' });

  await ctx.write('paper-cut', text.concat('Fold before cutting.\n'));

  const afterWrite = await ctx.resolve({ name: 'paper-cut' });

  expect(afterWrite).toMatchObject({ status: 'error' });
});

test('it aborts a retirement when a forget interrupts the calling step', async () => {
  const ctx = await setupTest();

  await ctx.write('bag-count', '---\nname: bag-count\ndescription: Count bags.\n---\n');

  const prepared = await ctx.resolve({ name: 'bag-count' });

  invariant(prepared.status === 'ok');

  const result = ctx.apply(prepared.input, {
    ...ctx.run,
    requireUncut: () => Promise.reject(new Error('cut')),
  });

  await Promise.allSettled([result]);

  await expect(result).rejects.toThrow('cut');

  const written = await readWrittenSkills(ctx.writer.db);

  expect(written.map((skill) => skill.name)).toStrictEqual(['bag-count']);
});

test.each(['delayed', 'failed'])(
  'it reports a saved retirement when the catalog refresh is %s',
  async (refresh) => {
    const ctx = await setupTest();

    await ctx.write('pond-log', '---\nname: pond-log\ndescription: Count water birds.\n---\n');

    const prepared = await ctx.resolve({ name: 'pond-log' });

    invariant(prepared.status === 'ok');

    const tool = buildSkillRetireTool({
      ...ctx.context,
      runInForceSeed: () =>
        refresh === 'delayed'
          ? Promise.resolve()
          : Promise.reject(new Error('catalog refresh failed')),
    });

    const result = await tool.run(
      { callID: 'retire', tool: tool.name, input: prepared.input, toolUseID: null },
      { callSequence: 3, run: ctx.run },
    );

    expect(result).toMatchObject({ status: 'error', message: expect.stringContaining('saved') });

    await ctx.context.runInForceSeed();

    expect(ctx.context.readInForce()?.conversationSkills).toStrictEqual([]);
  },
);
