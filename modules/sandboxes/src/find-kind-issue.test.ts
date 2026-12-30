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

test('it takes a kind whose network access it can check only later while the host is down', () => {
  const kind = {
    name: 'run',
    image: 'press:1',
    limits: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 },
    network: 'public',
  } as const;

  expect(findKindIssue('press.run', kind, null)).toBeNull();
});

test('it refuses a kind with network access the runtime lacks', () => {
  const kind = {
    name: 'run',
    image: 'press:1',
    limits: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 },
    network: 'public',
  } as const;

  expect(findKindIssue('press.run', kind, ['none'])).toMatch(/can't enforce/u);
});

test.each<{ name: string; kind: Partial<PersistentKind>; issue: RegExp }>([
  {
    name: 'public network and an answer',
    kind: { network: 'public', answer: () => Promise.resolve(new Response()) },
    issue: /one of the two/u,
  },
  {
    name: 'a page account and no public network',
    kind: { pageAccount: 'browser' },
    issue: /names the account browser in pageAccount/u,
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
