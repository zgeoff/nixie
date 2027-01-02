import { expect, test } from 'bun:test';
import { formatSessionStanding } from './format-session-standing.ts';

test.each([
  {
    how: 'started',
    state: 'starting',
    isFollowed: false,
    text: 'Awaiting confirmation from the service',
  },
  {
    how: 'started',
    state: 'running',
    isFollowed: true,
    text: 'Started by nixie',
  },
  {
    how: 'started',
    state: 'idle',
    isFollowed: false,
    text: 'No longer followed. It may still be running.',
  },
  {
    how: 'started',
    state: 'ended',
    isFollowed: false,
    text: 'Started by nixie',
  },
  {
    how: 'started',
    state: 'lost',
    isFollowed: false,
    text: 'Start unconfirmed',
  },
  {
    how: 'started',
    state: 'failed',
    isFollowed: false,
    text: 'The service couldn’t start this session',
  },
  {
    how: 'joined',
    state: 'waiting',
    isFollowed: true,
    text: 'Joined by nixie',
  },
  {
    how: 'joined',
    state: 'waiting',
    isFollowed: false,
    text: 'No longer followed. It may still be running.',
  },
  {
    how: 'joined',
    state: 'ended',
    isFollowed: false,
    text: 'Ended in the coding service',
  },
  {
    how: 'found',
    state: 'running',
    isFollowed: false,
    text: 'Found in the coding service',
  },
] as const)(
  'it says of a session that is $how and $state, followed $isFollowed: $text',
  (session) => {
    expect(formatSessionStanding(session)).toBe(session.text);
  },
);
