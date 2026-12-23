import { expect, test } from 'bun:test';
import { findLoopEventIssue } from './find-loop-event-issue.ts';

test.each([
  [{ kind: 'agent.cursor', clear: { messageID: 'm-1' }, payload: {} }, null],
  [
    {
      kind: 'agent.compacted',
      clear: { turnID: null, requestID: null },
      payload: { summary: 'Beans.' },
    },
    null,
  ],
  [{ kind: 'agent.compacted', clear: {}, payload: null }, null],
  [{ kind: 'agent.cursor', clear: {}, payload: {} }, 'agent.cursor has no usable messageID'],
  [{ kind: 'agent.compacted', clear: {}, payload: {} }, 'agent.compacted has no usable summary'],
])('it finds in %o the issue %p', (event, issue) => {
  expect(findLoopEventIssue({ ...event, atMs: 1000 })).toBe(issue);
});
