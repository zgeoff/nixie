import { expect, test } from 'bun:test';
import { findKindIssue } from './find-kind-issue.ts';
import type { PersistentKind, SandboxKind } from './types.ts';

test.each<{ name: string; kind: Partial<SandboxKind> }>([
  { name: 'no network', kind: {} },
  { name: 'no network and an answer', kind: { answer: () => Promise.resolve(new Response()) } },
  { name: 'public network', kind: { network: 'public' } },
])('it takes a kind with $name', (row) => {
  const kind = {
    name: 'run',
    image: 'press:1',
    limits: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 },
    ...row.kind,
  };

  expect(findKindIssue('press.run', kind, ['none', 'public'])).toBeNull();
});

test.each<{ name: string; kind: Partial<SandboxKind>; issue: string | null }>([
  {
    name: 'takes a kind whose network access it can check only later',
    kind: { network: 'public' },
    issue: null,
  },
  {
    name: 'refuses an empty list of hosts',
    kind: { network: { hosts: [] } },
    issue: 'press.run allows a list of hosts and names none; list them, or leave network out',
  },
])('it $name while the host is down', (row) => {
  const kind = {
    name: 'run',
    image: 'press:1',
    limits: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 },
    ...row.kind,
  };

  expect(findKindIssue('press.run', kind, null)).toBe(row.issue);
});

test.each<{ name: string; kind: Partial<PersistentKind>; issue: RegExp }>([
  {
    name: 'public network and an answer',
    kind: { network: 'public', answer: () => Promise.resolve(new Response()) },
    issue: /one of the two/u,
  },
  { name: 'an empty list of hosts', kind: { network: { hosts: [] } }, issue: /names none/u },
  {
    name: 'an account that tunnels and no public network',
    kind: { tunnelAccount: 'browser' },
    issue: /names the account browser in tunnelAccount/u,
  },
  {
    name: 'network access the runtime lacks',
    kind: { network: { hosts: ['garden.test'] } },
    issue: /can't enforce/u,
  },
])('it refuses a kind with $name', (row) => {
  const kind = {
    name: 'run',
    image: 'press:1',
    limits: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 },
    ...row.kind,
  };

  expect(findKindIssue('press.run', kind, ['none', 'public'])).toMatch(row.issue);
});
