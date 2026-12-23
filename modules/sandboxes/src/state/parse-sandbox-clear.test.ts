import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { SANDBOX_KINDS } from '../constants.ts';
import { parseSandboxClear } from './parse-sandbox-clear.ts';
import type { SandboxClear } from './parse-sandbox-clear.ts';

test.each<SandboxClear>([
  {
    kind: SANDBOX_KINDS.began,
    clear: {
      kind: 'press.run',
      key: null,
      spec: '{"image":"press","limits":{"vcpus":1,"memoryMiB":512,"diskMiB":1024},"network":"none"}',
      matters: false,
    },
  },
  {
    kind: SANDBOX_KINDS.began,
    clear: {
      kind: 'studio.desk',
      key: 'desk-1',
      spec: '{"image":"desk","limits":{"vcpus":2,"memoryMiB":512,"diskMiB":1024},"network":{"hosts":["orchard.test"]}}',
      matters: true,
    },
  },
  { kind: SANDBOX_KINDS.ready, clear: { replaces: null } },
  { kind: SANDBOX_KINDS.ready, clear: { replaces: 'sandbox-1' } },
])('it reads a well-formed $kind, and drops a field it does not know', (event) => {
  const clear = 'clear' in event ? event.clear : {};

  expect(parseSandboxClear(event.kind, { ...clear, stale: true })).toStrictEqual(event);
});

test.each([
  [SANDBOX_KINDS.slept],
  [SANDBOX_KINDS.woken],
  [SANDBOX_KINDS.leaving],
  [SANDBOX_KINDS.gone],
])('it takes nothing from the clear of %s', (kind) => {
  expect(parseSandboxClear(kind, { stale: true })).toStrictEqual({ kind });
});

test.each([
  ['sandboxes.began', { key: null, spec: '{}', matters: false }, 'kind'],
  ['sandboxes.began', { kind: 'press.run', key: null, spec: '{', matters: false }, 'spec'],
  [
    'sandboxes.began',
    {
      kind: 'press.run',
      key: null,
      spec: '{"image":"press","limits":{"vcpus":1,"memoryMiB":512,"diskMiB":1024}}',
      matters: false,
    },
    'spec',
  ],
  [
    'sandboxes.began',
    {
      kind: 'press.run',
      key: null,
      spec: '{"image":"press","limits":{"vcpus":1,"memoryMiB":512,"diskMiB":1024},"network":"none"}',
    },
    'matters',
  ],
  ['sandboxes.ready', {}, 'replaces'],
  ['sandboxes.ready', null, 'content'],
])('it refuses %s with %o, and names the field', (kind, clear, field) => {
  expect(() => parseSandboxClear(kind, clear)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});

test('it refuses a kind that is no sandboxes event', () => {
  expect(() => parseSandboxClear('sandboxes.moved', {})).toThrow(
    'sandboxes.moved is not a sandboxes event kind',
  );
});
