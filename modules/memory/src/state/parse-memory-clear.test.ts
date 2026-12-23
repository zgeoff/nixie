import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseMemoryClear } from './parse-memory-clear.ts';

test.each(['memory.item-written', 'memory.item-edited'])(
  'it reads the facts of a %s, and drops a field it does not know',
  (kind) => {
    const clear = parseMemoryClear(kind, {
      versions: { change: 'write', version: 2 },
      memory: {
        subject: 'shared',
        provenance: 'untrusted',
        untilMs: 9000,
        byOwner: false,
        stale: true,
      },
      stale: true,
    });

    expect(clear).toStrictEqual({
      kind: 'version',
      version: 2,
      subject: 'shared',
      provenance: 'untrusted',
      untilMs: 9000,
      byOwner: false,
    });
  },
);

test('it reads a version that has no end, from an import that names nobody who chose it', () => {
  const clear = parseMemoryClear('memory.item-written', {
    versions: { change: 'write', version: 1 },
    memory: { subject: 'owner', provenance: 'owner', untilMs: null },
  });

  expect(clear).toStrictEqual({
    kind: 'version',
    version: 1,
    subject: 'owner',
    provenance: 'owner',
    untilMs: null,
    byOwner: null,
  });
});

test.each([
  ['memory.item-flagged', { memory: { byOwner: true, stale: true } }, true],
  ['memory.item-restored', { memory: { byOwner: false } }, false],
  ['memory.item-retired', { memory: { lapse: true } }, null],
  ['memory.item-retired', { versions: { version: 2 } }, null],
])('it reads who chose a %s from %o', (kind, clear, byOwner) => {
  expect(parseMemoryClear(kind, clear)).toStrictEqual({ kind: 'state-change', byOwner });
});

test.each([
  ['memory.item-written', null, 'content'],
  ['memory.item-written', { versions: { change: 'write', version: 1 } }, 'memory'],
  [
    'memory.item-written',
    { versions: { change: 'write', version: 1 }, memory: { provenance: 'owner' } },
    'memory.subject',
  ],
  [
    'memory.item-edited',
    { versions: { change: 'write', version: 1 }, memory: { subject: 'owner' } },
    'memory.provenance',
  ],
  [
    'memory.item-edited',
    {
      versions: { change: 'write', version: 1 },
      memory: { subject: 'owner', provenance: 'owner' },
    },
    'memory.untilMs',
  ],
  [
    'memory.item-edited',
    {
      versions: { change: 'write', version: 1 },
      memory: { subject: 'owner', provenance: 'owner', untilMs: 'May' },
    },
    'memory.untilMs',
  ],
  [
    'memory.item-edited',
    {
      versions: { change: 'edit', version: 0 },
      memory: { subject: 'owner', provenance: 'owner', untilMs: null },
    },
    'versions.version',
  ],
  ['memory.item-flagged', { memory: { byOwner: 'yes' } }, 'memory.byOwner'],
])('it refuses %s with %o, and names the field', (kind, clear, field) => {
  expect(() => parseMemoryClear(kind, clear)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
