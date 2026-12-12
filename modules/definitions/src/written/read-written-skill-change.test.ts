import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withWriteTransaction } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import invariant from 'tiny-invariant';
import { checkSkillFiles } from '../skill/check-skill-files';
import { readWrittenSkillChange } from './read-written-skill-change';
import { writeWrittenSkill } from './write-written-skill';
import { writeWrittenSkillState } from './write-written-skill-state';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-written-change-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const writer = await startTestWriter({
    dataDir: directory,
    clock: { now: () => Date.parse('2026-10-16T09:00:00Z'), sleep: () => Promise.resolve() },
  });

  stack.defer(() => writer.stop());

  return { writer };
}

test('it shows every file of a skill the definitions repo lacks as added, while it is in force', async () => {
  const ctx = await setupTest();

  const text = '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n';
  const skill = checkSkillFiles('tide-tables', [{ path: 'SKILL.md', text }]);

  invariant('skillHash' in skill);

  await withWriteTransaction(ctx.writer, (tx) =>
    writeWrittenSkill(tx, {
      approvalID: '5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31',
      proposalID: 'k3vq8m2xpa',
      skill,
      approvedAt: 1,
    }),
  );

  const change = await readWrittenSkillChange(
    ctx.writer.db,
    '5b1e0c7a-3d9f-4e62-8a14-7c2f6b0d9e31',
  );

  expect(change).toStrictEqual({
    name: 'tide-tables',
    isInForce: true,
    isInRepo: false,
    files: [{ path: 'SKILL.md', before: null, after: text }],
  });
});

test('it marks a written skill that was retired as no longer in force', async () => {
  const ctx = await setupTest();

  const text = '---\nname: bird-log\ndescription: Logs a bird sighting.\n---\n';
  const skill = checkSkillFiles('bird-log', [{ path: 'SKILL.md', text }]);

  invariant('skillHash' in skill);

  await withWriteTransaction(ctx.writer, async (tx) => {
    await writeWrittenSkill(tx, {
      approvalID: '9e4a2f61-7b0c-4d38-b5e2-1a6c8f3d0b74',
      proposalID: 'p7wq2n4kzc',
      skill,
      approvedAt: 1,
    });

    await writeWrittenSkillState(tx, {
      approvalID: '9e4a2f61-7b0c-4d38-b5e2-1a6c8f3d0b74',
      to: 'retired',
      at: 2,
    });
  });

  const change = await readWrittenSkillChange(
    ctx.writer.db,
    '9e4a2f61-7b0c-4d38-b5e2-1a6c8f3d0b74',
  );

  expect(change?.isInForce).toBe(false);
});

test('it returns null for an approval that wrote no skill', async () => {
  const ctx = await setupTest();

  const change = await readWrittenSkillChange(
    ctx.writer.db,
    '0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f',
  );

  expect(change).toBeNull();
});
