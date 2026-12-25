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
        labelsProvenance: 'owner',
        untilMs: 9000,
        wordsVersion: 1,
        writer: { byOwner: true, threadID: null, model: null },
        byOwner: false,
        threadID: 'thread-1',
        moveID: 'action-1',
        stale: true,
      },
      stale: true,
    });

    expect(clear).toStrictEqual({
      kind: 'version',
      version: 2,
      subject: 'shared',
      provenance: 'untrusted',
      labelsProvenance: 'owner',
      untilMs: 9000,
      wordsVersion: 1,
      writer: { byOwner: true, threadID: null, model: null },
      maker: { madeBy: 'assistant', threadID: 'thread-1', moveID: 'action-1' },
    });
  },
);

test('it reads a version that has no end, from an import that names nobody who chose it', () => {
  const clear = parseMemoryClear('memory.item-written', {
    versions: { change: 'write', version: 1 },
    memory: {
      subject: 'owner',
      provenance: 'owner',
      labelsProvenance: 'owner',
      untilMs: null,
      wordsVersion: 1,
      writer: { byOwner: true, threadID: null, model: null },
    },
  });

  expect(clear).toStrictEqual({
    kind: 'version',
    version: 1,
    subject: 'owner',
    provenance: 'owner',
    labelsProvenance: 'owner',
    untilMs: null,
    wordsVersion: 1,
    writer: { byOwner: true, threadID: null, model: null },
    maker: null,
  });
});

test.each([
  ['memory.item-flagged', { memory: { byOwner: true, stale: true } }, 'owner'],
  ['memory.item-restored', { memory: { byOwner: false } }, 'assistant'],
  ['memory.item-retired', { memory: { lapse: true } }, 'end-time'],
  ['memory.item-retired', { versions: { version: 2 } }, 'undefined'],
])('it reads who chose a %s from %o', (kind, clear, madeBy) => {
  const parsed = parseMemoryClear(kind, clear);

  expect(String(parsed.maker?.madeBy)).toBe(madeBy);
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
    'memory.labelsProvenance',
  ],
  [
    'memory.item-edited',
    {
      versions: { change: 'write', version: 1 },
      memory: {
        subject: 'owner',
        provenance: 'owner',
        labelsProvenance: 'owner',
        untilMs: 'May',
      },
    },
    'memory.untilMs',
  ],
  [
    'memory.item-edited',
    {
      versions: { change: 'edit', version: 0 },
      memory: {
        subject: 'owner',
        provenance: 'owner',
        labelsProvenance: 'owner',
        untilMs: null,
        wordsVersion: 1,
        writer: { byOwner: true, threadID: null, model: null },
      },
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
