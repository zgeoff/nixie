import { expect, test } from 'bun:test';
import { pickSessionBadge } from './pick-session-badge.ts';

test.each([
  { how: 'started', state: 'running', badge: { tone: 'sky', text: 'Running' } },
  { how: 'started', state: 'waiting', badge: { tone: 'pink', text: 'Waiting for you' } },
  { how: 'started', state: 'idle', badge: { tone: 'plain', text: 'Idle' } },
  { how: 'started', state: 'lost', badge: { tone: 'yellow', text: 'Out of reach' } },
  { how: 'started', state: 'failed', badge: { tone: 'yellow', text: 'It did not start' } },
  { how: 'joined', state: 'waiting', badge: null },
] as const)('it gives $badge for a session that is $how and $state', (row) => {
  expect(pickSessionBadge({ how: row.how, state: row.state, isFollowed: true })).toStrictEqual(
    row.badge,
  );
});

test.each([
  { state: 'waiting', badge: null },
  { state: 'ended', badge: { tone: 'plain', text: 'Ended' } },
] as const)('it gives $badge for a $state session that nixie let go', (row) => {
  expect(pickSessionBadge({ how: 'started', state: row.state, isFollowed: false })).toStrictEqual(
    row.badge,
  );
});
