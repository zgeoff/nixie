import { expect, test } from 'bun:test';
import { readCall } from '../utils/read-call';
import { seedRingingCall } from './seed-ringing-call';
import { startTestCalls } from './start-test-calls';

test('it seeds a call that rings, with its task and no carrying device', async () => {
  const ctx = await startTestCalls();
  const seeded = await seedRingingCall(ctx.context);
  const call = await readCall(ctx.writer.db, seeded.callID);

  expect([call?.state, call?.startedBy, call?.carryingSession, call?.taskID]).toStrictEqual([
    'ringing',
    'nixie',
    '',
    ctx.createdTasks[0]?.taskID,
  ]);
});
