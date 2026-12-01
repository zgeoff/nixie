import { expect, test } from 'bun:test';
import type { AdminHealth } from '../types';
import { formatHealth } from './format-health';

test.each<[AdminHealth['gateway'], string]>([
  [{ state: 'off' }, 'Off: this nixie runs no model gateway.'],
  [{ state: 'unreachable' }, 'Not answering: nixie could not reach the gateway.'],
  [{ state: 'reachable', isLost: false, routes: [] }, 'Answering, and no route is at its limit.'],
  [
    {
      state: 'reachable',
      isLost: false,
      routes: [
        { route: 'chat', provider: 'anthropic', isTripped: true },
        { route: 'work', provider: 'anthropic', isTripped: false },
      ],
    },
    'Answering. At its limit: chat.',
  ],
  [
    { state: 'reachable', isLost: true, routes: [] },
    'Answering, but it lost its counts. Check the spending page.',
  ],
])('#formatHealth gateway words %j', (gateway, text) => {
  expect(
    formatHealth({ gateway, planLogins: { state: 'off' }, backup: { state: 'off' } }).gateway,
  ).toBe(text);
});

test('#formatHealth plan logins words each login with its route and plan', () => {
  const text = formatHealth({
    gateway: { state: 'off' },
    backup: { state: 'off' },
    planLogins: {
      state: 'read',
      logins: [
        { route: 'plan-a', status: 'active', planType: 'plus' },
        { route: 'plan-b', status: 'needs_login', planType: null },
      ],
    },
  });

  expect(text.planLogins).toStrictEqual([
    'plan-a (plus): signed in',
    'plan-b: needs a new sign-in',
  ]);
});

test('#formatHealth plan logins says when no plan route holds a login', () => {
  const text = formatHealth({
    gateway: { state: 'off' },
    backup: { state: 'off' },
    planLogins: { state: 'read', logins: [] },
  });

  expect(text.planLogins).toStrictEqual(['No plan route holds a login.']);
});

test.each<[AdminHealth['backup'], string]>([
  [{ state: 'off' }, 'Off: this nixie keeps no backups.'],
  [{ state: 'on', lastGoodAt: null }, 'No backup has reached the repository yet.'],
  [
    { state: 'on', lastGoodAt: new Date('2026-12-01T09:30:00Z') },
    'Last good backup: 2026-12-01 09:30 UTC.',
  ],
])('#formatHealth backup words %j', (backup, text) => {
  expect(
    formatHealth({ gateway: { state: 'off' }, planLogins: { state: 'off' }, backup }).backup,
  ).toBe(text);
});
