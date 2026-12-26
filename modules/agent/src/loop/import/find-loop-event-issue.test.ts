import { expect, test } from 'bun:test';
import { findLoopEventIssue } from './find-loop-event-issue.ts';

test.each([
  [{ kind: 'agent.cursor', clear: { messageID: 'm-1' }, payload: {} }, null],
  [
    {
      kind: 'agent.compacted',
      clear: { turnID: null, requestID: null, zone: null },
      payload: { summary: 'Beans.' },
    },
    null,
  ],
  [
    {
      kind: 'agent.compacted',
      clear: { turnID: null, requestID: null, zone: null },
      payload: null,
    },
    null,
  ],
  [{ kind: 'agent.compacted', clear: {}, payload: null }, 'agent.compacted has no usable turnID'],
  [{ kind: 'agent.cursor', clear: {}, payload: {} }, 'agent.cursor has no usable messageID'],
  [
    { kind: 'agent.compacted', clear: { turnID: null, requestID: null, zone: null }, payload: {} },
    'agent.compacted has no usable summary',
  ],
])('it finds in %o the issue %p', (event, issue) => {
  expect(findLoopEventIssue(event)).toBe(issue);
});
