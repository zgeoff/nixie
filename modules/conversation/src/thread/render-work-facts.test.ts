import { expect, test } from 'bun:test';
import { renderWorkFacts } from './render-work-facts.ts';
import type { ConversationInbox } from './types.ts';

// A check that the user started, which returns to nobody.
function setupTest(): ConversationInbox {
  return {
    inboxID: 'conversation-inbox/1',
    threadID: 'thread-1',
    membershipID: 'membership-1',
    assignmentID: 'assignment-1',
    agentID: 'agent-original',
    kind: 'check',
    isFollowUp: false,
    isBlind: false,
    returnTo: null,
    report: null,
    model: null,
  };
}

test.each<[string, Partial<ConversationInbox>, string]>([
  [
    'says the reply wakes the agent in its chat',
    { returnTo: { subject: 'conversation', wake: true } },
    'Your final reply goes back to your chat and wakes you there.',
  ],
  [
    'says a deferred reply waits to be read',
    { returnTo: { subject: 'thread-2', wake: false } },
    'Your final reply waits in thread thread-2 until you next read it.',
  ],
  [
    'says a private report wakes nobody',
    { report: { subject: 'conversation' } },
    'Robin alone receives your final reply in your chat. No agent is woken there.',
  ],
  ['says a reply that returns nowhere stays', {}, 'Your reply stays here.'],
  ['says a follow-up stays', { kind: 'chat', isFollowUp: true }, 'The check has finished.'],
  [
    'names no chat to a blind review',
    { isBlind: true, returnTo: { subject: 'conversation', wake: true } },
    'Your final reply goes back to the caller and wakes you there.',
  ],
])('it %s', (_name, change, expected) => {
  expect(renderWorkFacts({ ...setupTest(), ...change }, 'Robin')).toContain(expected);
});

test('it says nothing of an ordinary chat', () => {
  expect(renderWorkFacts({ ...setupTest(), kind: 'chat' }, 'Robin')).toBe('');
});
