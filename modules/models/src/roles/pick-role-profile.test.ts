import { expect, test } from 'bun:test';
import type { ReadProfile } from '../types.ts';
import { pickRoleProfile } from './pick-role-profile.ts';

test.each([
  {
    role: 'conversation',
    conversation: null,
    task: null,
    isBootstrapSet: false,
    expected: { kind: 'none' },
  },
  {
    role: 'task',
    conversation: null,
    task: null,
    isBootstrapSet: false,
    expected: { kind: 'none' },
  },
  {
    role: 'conversation',
    conversation: null,
    task: null,
    isBootstrapSet: true,
    expected: {
      kind: 'set',
      from: 'bootstrap',
      profileID: null,
      profile: 'bootstrap-profile',
      contextWindow: 100_000,
      prices: null,
      changedAtMs: 600,
      issue: null,
    },
  },
  {
    role: 'task',
    conversation: null,
    task: null,
    isBootstrapSet: true,
    expected: {
      kind: 'set',
      from: 'bootstrap',
      profileID: null,
      profile: 'bootstrap-profile',
      contextWindow: 100_000,
      prices: null,
      changedAtMs: 600,
      issue: null,
    },
  },
  {
    role: 'conversation',
    conversation: 'daily',
    task: 'deep',
    isBootstrapSet: true,
    expected: {
      kind: 'set',
      from: 'stored',
      profileID: 'daily',
      profile: 'daily-profile',
      contextWindow: 200_000,
      prices: 'daily-prices',
      changedAtMs: 600,
      issue: null,
    },
  },
  {
    role: 'task',
    conversation: 'daily',
    task: 'deep',
    isBootstrapSet: true,
    expected: {
      kind: 'set',
      from: 'stored',
      profileID: 'deep',
      profile: 'deep-profile',
      contextWindow: 400_000,
      prices: null,
      changedAtMs: 700,
      issue: null,
    },
  },
  {
    role: 'task',
    conversation: 'daily',
    task: null,
    isBootstrapSet: true,
    expected: {
      kind: 'set',
      from: 'stored',
      profileID: 'daily',
      profile: 'daily-profile',
      contextWindow: 200_000,
      prices: 'daily-prices',
      changedAtMs: 600,
      issue: null,
    },
  },
  {
    role: 'task',
    conversation: null,
    task: 'deep',
    isBootstrapSet: true,
    expected: {
      kind: 'set',
      from: 'stored',
      profileID: 'deep',
      profile: 'deep-profile',
      contextWindow: 400_000,
      prices: null,
      changedAtMs: 700,
      issue: null,
    },
  },
  {
    role: 'conversation',
    conversation: null,
    task: 'deep',
    isBootstrapSet: true,
    expected: {
      kind: 'set',
      from: 'bootstrap',
      profileID: null,
      profile: 'bootstrap-profile',
      contextWindow: 100_000,
      prices: null,
      changedAtMs: 600,
      issue: null,
    },
  },
  {
    role: 'task',
    conversation: 'broken',
    task: null,
    isBootstrapSet: true,
    expected: { kind: 'invalid', issue: 'the profile broken no longer reads: set effort' },
  },
  {
    role: 'conversation',
    conversation: 'gone',
    task: null,
    isBootstrapSet: true,
    expected: {
      kind: 'invalid',
      issue: 'the conversation role names the profile gone, which is not defined',
    },
  },
  {
    role: 'task',
    conversation: 'gone',
    task: null,
    isBootstrapSet: true,
    expected: {
      kind: 'invalid',
      issue: 'the conversation role names the profile gone, which is not defined',
    },
  },
  {
    role: 'task',
    conversation: 'daily',
    task: 'gone',
    isBootstrapSet: true,
    expected: {
      kind: 'invalid',
      issue: 'the task role names the profile gone, which is not defined',
    },
  },
] as const)(
  'it picks $expected.kind for the $role role with conversation $conversation, task $task and a bootstrap profile $isBootstrapSet',
  (row) => {
    const profiles = new Map<string, ReadProfile<string, string>>([
      [
        'daily',
        {
          kind: 'valid',
          profile: 'daily-profile',
          contextWindow: 200_000,
          prices: 'daily-prices',
          changedAtMs: 500,
        },
      ],
      [
        'deep',
        {
          kind: 'valid',
          profile: 'deep-profile',
          contextWindow: 400_000,
          prices: null,
          changedAtMs: 700,
        },
      ],
      ['broken', { kind: 'invalid', issue: 'the profile broken no longer reads: set effort' }],
    ]);

    const bootstrap = row.isBootstrapSet
      ? { profile: 'bootstrap-profile', contextWindow: 100_000 }
      : null;

    const picked = pickRoleProfile(row.role, {
      roles: { conversation: row.conversation, task: row.task, changedAtMs: 600 },
      profiles,
      bootstrap,
      damage: null,
    });

    expect(picked).toStrictEqual(row.expected);
  },
);

test.each([
  {
    isBootstrapSet: true,
    expected: {
      kind: 'set',
      from: 'fallback',
      profileID: null,
      profile: 'bootstrap-profile',
      contextWindow: 100_000,
      prices: null,
      changedAtMs: null,
      issue: 'the stored value of roles is damaged',
    },
  },
  {
    isBootstrapSet: false,
    expected: { kind: 'invalid', issue: 'the stored value of roles is damaged' },
  },
] as const)(
  'it runs a role on damaged settings unpriced, saying why, with a bootstrap profile $isBootstrapSet',
  (row) => {
    const profiles = new Map<string, ReadProfile<string, string>>([
      [
        'daily',
        {
          kind: 'valid',
          profile: 'daily-profile',
          contextWindow: 200_000,
          prices: 'daily-prices',
          changedAtMs: 500,
        },
      ],
    ]);

    const bootstrap = row.isBootstrapSet
      ? { profile: 'bootstrap-profile', contextWindow: 100_000 }
      : null;

    const picked = pickRoleProfile('task', {
      roles: { conversation: 'daily', task: null, changedAtMs: 600 },
      profiles,
      bootstrap,
      damage: 'the stored value of roles is damaged',
    });

    expect(picked).toStrictEqual(row.expected);
  },
);
