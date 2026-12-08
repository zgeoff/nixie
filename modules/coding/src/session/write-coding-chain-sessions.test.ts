import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestCoding } from '../test-utils/start-test-coding';
import { writeCodingChainSessions } from './write-coding-chain-sessions';

function setupTest() {
  return startTestCoding();
}

test('#writeCodingChainSessions labels the step of a task that binds a session, and gives none for a task with no session', async () => {
  const ctx = await setupTest();
  const claim = await ctx.claimConversation();

  ctx.adapter.addSession({
    id: 'cloud.3f9a1c2e.5b8e2d41',
    name: 'garden planner',
    state: 'idle',
  });

  const listed = await ctx.callTool(claim, 'coding.list_sessions', {});

  invariant(listed.outcome.status === 'ok', 'coding.list_sessions succeeds');

  const session = /"id":"(?<id>[^"]+)"/u.exec(JSON.stringify(listed.outcome.result))?.groups?.[
    'id'
  ];

  invariant(session !== undefined, 'coding.list_sessions lists the session');

  const taskID = await ctx.startTask(claim, {
    name: 'Your garden planner',
    brief: 'Watch for a question.',
    session,
  });

  const steps = await writeCodingChainSessions(ctx.context, [taskID, 'conversation']);

  expect(steps).toStrictEqual(
    new Map([[taskID, { kind: 'coding', label: 'Coding session', id: session }]]),
  );
});
