import { expect, test } from 'bun:test';
import { startCodingHost } from './start-coding-host.ts';

test('it takes every call to the service that another process serves, with the key', async () => {
  const host = await startCodingHost({}, { isServed: true });

  host.outside.addSession({ sessionID: 'shed', name: 'Paint the shed' });

  await host.connect();

  const codingID = await host.start('home');
  const shedID = await host.join('home', 'Paint the shed');

  await host.readAs('home', 'coding.steer', { codingID: shedID, text: 'Use green.' });
  await host.readAs('home', 'coding.message', { codingID, text: 'Which hinge?' });

  const read = await host.readAs('home', 'coding.read', { codingID });

  host.outside.answerMessage('session-2', 'The oak one.');

  await host.runWorker('coding.follow');
  await host.readAs('home', 'coding.stop', { codingID });

  const heard = await host.readHeard('home');

  expect({
    calls: [...new Set(host.outside.calls.map((call) => call.call))],
    principal: host.outside.getPrincipal(),
    read,
    heard: JSON.stringify(heard).includes('The oak one.'),
    state: host.outside.listSessions().find((session) => session.sessionID === 'session-2')?.state,
  }).toStrictEqual({
    calls: expect.toIncludeSameMembers(['start', 'list', 'read', 'steer', 'message', 'stop']),
    principal: 'nixie',
    read: { kind: 'session', lastReply: null, question: null, state: 'running' },
    heard: true,
    state: 'ended',
  });
});
