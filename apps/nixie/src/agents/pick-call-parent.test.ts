import { expect, test } from 'bun:test';
import { pickCallParent } from './pick-call-parent.ts';

test('#pickCallParent rings the only active agent of a thread when none is named', () => {
  const parent = pickCallParent(
    'garden',
    [{ agentID: 'fern', inboxID: 'fern-inbox', name: 'Fern' }],
    undefined,
  );

  expect(parent).toStrictEqual({
    kind: 'found',
    threadID: 'garden',
    agentID: 'fern',
    agentInboxID: 'fern-inbox',
  });
});

test('#pickCallParent rings the agent that is named among several', () => {
  const parent = pickCallParent(
    'garden',
    [
      { agentID: 'fern', inboxID: 'fern-inbox', name: 'Fern' },
      { agentID: 'moss', inboxID: 'moss-inbox', name: 'Moss' },
    ],
    'moss',
  );

  expect(parent).toStrictEqual({
    kind: 'found',
    threadID: 'garden',
    agentID: 'moss',
    agentInboxID: 'moss-inbox',
  });
});

test('#pickCallParent asks who to ring in a thread with several agents', () => {
  const parent = pickCallParent(
    'garden',
    [
      { agentID: 'fern', inboxID: 'fern-inbox', name: 'Fern' },
      { agentID: 'moss', inboxID: 'moss-inbox', name: 'Moss' },
    ],
    undefined,
  );

  expect(parent).toStrictEqual({
    kind: 'choose-agent',
    agents: [
      { agentID: 'fern', name: 'Fern' },
      { agentID: 'moss', name: 'Moss' },
    ],
  });
});

test('#pickCallParent refuses an agent that is not in the thread', () => {
  const parent = pickCallParent(
    'garden',
    [{ agentID: 'fern', inboxID: 'fern-inbox', name: 'Fern' }],
    'moss',
  );

  expect(parent).toStrictEqual({
    kind: 'unknown-agent',
    agents: [{ agentID: 'fern', name: 'Fern' }],
  });
});

test('#pickCallParent refuses a thread with no active agent', () => {
  expect(pickCallParent('garden', [], undefined)).toStrictEqual({ kind: 'no-agent' });
});
