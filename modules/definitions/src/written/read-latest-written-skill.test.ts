import { expect, test } from 'bun:test';
import { withWriteTransaction } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import invariant from 'tiny-invariant';
import { checkSkillFiles } from '../skill/check-skill-files';
import { readLatestWrittenSkill } from './read-latest-written-skill';
import { writeWrittenSkill } from './write-written-skill';
import { writeWrittenSkillState } from './write-written-skill-state';

test('it reads the newest write even when two versions share a timestamp and the latest was retired', async () => {
  const ctx = await startTestLog();

  const first = checkSkillFiles('measure-rain', [
    { path: 'SKILL.md', text: '---\nname: measure-rain\ndescription: Measure rain.\n---\n' },
  ]);

  const next = checkSkillFiles('measure-rain', [
    {
      path: 'SKILL.md',
      text: '---\nname: measure-rain\ndescription: Measure rain each day.\n---\n',
    },
  ]);

  invariant('skillHash' in first && 'skillHash' in next);

  await withWriteTransaction(ctx.writer, async (tx) => {
    await writeWrittenSkill(tx, {
      approvalID: 'c5c7e6d1-3d3a-463d-b672-fec484f396d2',
      proposalID: 'tjcz3k31ca',
      approvedAt: 10,
      skill: first,
    });

    await writeWrittenSkill(tx, {
      approvalID: 'ac44d6c1-0edd-431e-8888-9e21435af418',
      proposalID: '2mlbjn590d',
      approvedAt: 10,
      skill: next,
    });

    await writeWrittenSkillState(tx, {
      approvalID: 'ac44d6c1-0edd-431e-8888-9e21435af418',
      at: 10,
      to: 'retired',
    });
  });

  const latest = await readLatestWrittenSkill(ctx.writer.db, 'measure-rain');

  expect(latest).toStrictEqual({
    approvalIDs: [],
    approvalID: 'ac44d6c1-0edd-431e-8888-9e21435af418',
    writeID: '2mlbjn590d',
    skillHash: next.skillHash,
    state: 'retired',
    hasSource: false,
  });
});

test('it returns null when the assistant never wrote the skill', async () => {
  const ctx = await startTestLog();
  const latest = await readLatestWrittenSkill(ctx.writer.db, 'arrange-flowers');

  expect(latest).toBeNull();
});
