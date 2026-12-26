import { expect, test } from 'bun:test';
import { formatSessionStanding } from './format-session-standing.ts';

test.each([
  {
    how: 'started',
    state: 'starting',
    isFollowed: false,
    text: 'outside nixie, awaiting confirmation from the service',
  },
  {
    how: 'started',
    state: 'running',
    isFollowed: true,
    text: 'runs outside nixie, which started it',
  },
  {
    how: 'started',
    state: 'idle',
    isFollowed: false,
    text: 'let go, and may still run outside nixie, which started it',
  },
  {
    how: 'started',
    state: 'ended',
    isFollowed: false,
    text: 'ran outside nixie, which started it',
  },
  {
    how: 'started',
    state: 'lost',
    isFollowed: false,
    text: 'may run outside nixie, which never learned whether it started',
  },
  { how: 'started', state: 'failed', isFollowed: false, text: 'was to run outside nixie' },
  {
    how: 'joined',
    state: 'waiting',
    isFollowed: true,
    text: 'runs outside nixie, which did not start it',
  },
  {
    how: 'joined',
    state: 'waiting',
    isFollowed: false,
    text: 'let go, and may still run outside nixie, which did not start it',
  },
  {
    how: 'joined',
    state: 'ended',
    isFollowed: false,
    text: 'ended · ran outside nixie, which did not start it',
  },
  {
    how: 'found',
    state: 'running',
    isFollowed: false,
    text: 'runs outside nixie, which did not start it',
  },
] as const)(
  'it says of a session that is $how and $state, followed $isFollowed: $text',
  (session) => {
    expect(formatSessionStanding(session)).toBe(session.text);
  },
);
