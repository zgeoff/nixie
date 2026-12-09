import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recordSkillPin } from '@heynixie/skills';
import { buildMockToolContext } from '@heynixie/tools/test-utils';
import { startTestLog } from '../test-utils/start-test-log';
import { readStarterSkills } from './read-starter-skills';

async function setupTest() {
  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-starter-skills-'));

  onTestFinished(() => rm(dataDir, { recursive: true, force: true }));

  const log = await startTestLog(dataDir);

  onTestFinished(() => log.writer.stop());

  return { log };
}

test('it gives the conversation the skills in force on its list while its thread has no pin', async () => {
  const ctx = await setupTest();

  const skills = await readStarterSkills(
    ctx.log,
    {
      conversationSkills: ['knot-tying', 'tide-tables'],
      skills: [
        { name: 'knot-tying', skillHash: 'hash-knots-1', origin: 'definitions' },
        { name: 'tide-tables', skillHash: 'hash-tides-1', origin: 'definitions' },
      ],
    },
    buildMockToolContext({ run: { thread: 'conversation' } }).run,
  );

  expect(skills).toStrictEqual(['knot-tying', 'tide-tables']);
});

test("it leaves out a skill seeded after the conversation's pin, which the conversation cannot read", async () => {
  const ctx = await setupTest();

  await recordSkillPin(ctx.log, {
    thread: 'conversation',
    inForce: {
      snapshotHash: 'snapshot-1',
      personaVersion: 'persona-1',
      skills: [{ name: 'tide-tables', skillHash: 'hash-tides-1', origin: 'definitions' }],
    },
    list: ['tide-tables'],
  });

  const skills = await readStarterSkills(
    ctx.log,
    {
      conversationSkills: ['knot-tying', 'tide-tables'],
      skills: [
        { name: 'knot-tying', skillHash: 'hash-knots-1', origin: 'definitions' },
        { name: 'tide-tables', skillHash: 'hash-tides-1', origin: 'definitions' },
      ],
    },
    buildMockToolContext({ run: { thread: 'conversation' } }).run,
  );

  expect(skills).toStrictEqual(['tide-tables']);
});

test("it leaves out a skill on the conversation's pin that a later seed removed, which a task could not pin", async () => {
  const ctx = await setupTest();

  await recordSkillPin(ctx.log, {
    thread: 'conversation',
    inForce: {
      snapshotHash: 'snapshot-1',
      personaVersion: 'persona-1',
      skills: [
        { name: 'knot-tying', skillHash: 'hash-knots-1', origin: 'definitions' },
        { name: 'tide-tables', skillHash: 'hash-tides-1', origin: 'definitions' },
      ],
    },
    list: ['knot-tying', 'tide-tables'],
  });

  const skills = await readStarterSkills(
    ctx.log,
    {
      conversationSkills: ['tide-tables'],
      skills: [{ name: 'tide-tables', skillHash: 'hash-tides-2', origin: 'definitions' }],
    },
    buildMockToolContext({ run: { thread: 'conversation' } }).run,
  );

  expect(skills).toStrictEqual(['tide-tables']);
});

test('it gives a started task only the pinned skills on its own list', async () => {
  const ctx = await setupTest();

  await recordSkillPin(ctx.log, {
    thread: 'task-1',
    inForce: {
      snapshotHash: 'snapshot-1',
      personaVersion: 'persona-1',
      skills: [
        { name: 'knot-tying', skillHash: 'hash-knots-1', origin: 'definitions' },
        { name: 'tide-tables', skillHash: 'hash-tides-1', origin: 'definitions' },
      ],
    },
    list: ['knot-tying', 'tide-tables'],
  });

  const skills = await readStarterSkills(
    ctx.log,
    {
      conversationSkills: ['knot-tying', 'tide-tables'],
      skills: [
        { name: 'knot-tying', skillHash: 'hash-knots-1', origin: 'definitions' },
        { name: 'tide-tables', skillHash: 'hash-tides-1', origin: 'definitions' },
      ],
    },
    buildMockToolContext({ run: { thread: 'task-1', skills: ['tide-tables'] } }).run,
  );

  expect(skills).toStrictEqual(['tide-tables']);
});

test('it gives no skill when no definitions are in force', async () => {
  const ctx = await setupTest();

  const skills = await readStarterSkills(
    ctx.log,
    null,
    buildMockToolContext({ run: { thread: 'conversation' } }).run,
  );

  expect(skills).toStrictEqual([]);
});
