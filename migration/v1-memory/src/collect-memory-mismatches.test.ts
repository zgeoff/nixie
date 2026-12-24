import { expect, test } from 'bun:test';
import { collectMemoryMismatches } from './collect-memory-mismatches.ts';

function setupTest() {
  return { collect: collectMemoryMismatches };
}

test.each([
  {
    name: 'no mismatch when the staged item reads as v1 showed it',
    staged: {},
    row: {},
    versions: null,
    what: [],
  },
  {
    name: 'a missing item',
    staged: { versions: [] },
    row: {},
    versions: null,
    what: ['memory-item-missing'],
  },
  {
    name: 'another short ID',
    staged: { shortID: 'kother' },
    row: {},
    versions: null,
    what: ['memory-item-short-id'],
  },
  {
    name: 'another pin',
    staged: { isPinned: false },
    row: {},
    versions: null,
    what: ['memory-item-pin'],
  },
  {
    name: 'another state',
    staged: { isRetired: true },
    row: {},
    versions: null,
    what: ['memory-item-state'],
  },
  {
    name: 'another newest version than the v1 item row',
    staged: {},
    row: { version: 4 },
    versions: null,
    what: ['memory-item-version'],
  },
  {
    name: 'another version list',
    staged: {},
    row: {},
    versions: [
      {
        version: 3,
        isErased: false,
        keyGone: null,
        text: 'Waters the ferns weekly',
        gist: 'ferns',
        topic: 'garden',
        triggers: ['fern'],
        subject: 'self',
        provenance: 'owner',
        untilMs: null,
        sourceStates: [],
      },
    ],
    what: ['memory-item-versions'],
  },
  {
    name: 'other text',
    staged: {},
    row: {},
    versions: [
      {
        version: 2,
        isErased: false,
        keyGone: null,
        text: 'Waters the roses',
        gist: 'ferns',
        topic: 'garden',
        triggers: ['fern'],
        subject: 'self',
        provenance: 'owner',
        untilMs: null,
        sourceStates: ['present'],
      },
      {
        version: 3,
        isErased: false,
        keyGone: null,
        text: 'Waters the ferns weekly',
        gist: 'ferns',
        topic: 'garden',
        triggers: ['fern'],
        subject: 'self',
        provenance: 'owner',
        untilMs: null,
        sourceStates: [],
      },
    ],
    what: ['memory-version-text'],
  },
  {
    name: 'other labels',
    staged: {},
    row: {},
    versions: [
      {
        version: 2,
        isErased: false,
        keyGone: null,
        text: 'Waters the ferns',
        gist: 'roses',
        topic: 'garden',
        triggers: ['fern'],
        subject: 'self',
        provenance: 'owner',
        untilMs: null,
        sourceStates: ['present'],
      },
      {
        version: 3,
        isErased: false,
        keyGone: null,
        text: 'Waters the ferns weekly',
        gist: 'ferns',
        topic: 'garden',
        triggers: ['fern'],
        subject: 'self',
        provenance: 'owner',
        untilMs: null,
        sourceStates: [],
      },
    ],
    what: ['memory-version-text'],
  },
  {
    name: 'another subject',
    staged: {},
    row: {},
    versions: [
      {
        version: 2,
        isErased: false,
        keyGone: null,
        text: 'Waters the ferns',
        gist: 'ferns',
        topic: 'garden',
        triggers: ['fern'],
        subject: 'assistant',
        provenance: 'owner',
        untilMs: null,
        sourceStates: ['present'],
      },
      {
        version: 3,
        isErased: false,
        keyGone: null,
        text: 'Waters the ferns weekly',
        gist: 'ferns',
        topic: 'garden',
        triggers: ['fern'],
        subject: 'self',
        provenance: 'owner',
        untilMs: null,
        sourceStates: [],
      },
    ],
    what: ['memory-version-facts'],
  },
  {
    name: 'a cited source left out',
    staged: {},
    row: {},
    versions: [
      {
        version: 2,
        isErased: false,
        keyGone: null,
        text: 'Waters the ferns',
        gist: 'ferns',
        topic: 'garden',
        triggers: ['fern'],
        subject: 'self',
        provenance: 'owner',
        untilMs: null,
        sourceStates: [],
      },
      {
        version: 3,
        isErased: false,
        keyGone: null,
        text: 'Waters the ferns weekly',
        gist: 'ferns',
        topic: 'garden',
        triggers: ['fern'],
        subject: 'self',
        provenance: 'owner',
        untilMs: null,
        sourceStates: [],
      },
    ],
    what: ['memory-version-cites'],
  },
  {
    name: 'a source the log never held',
    staged: {},
    row: {},
    versions: [
      {
        version: 2,
        isErased: false,
        keyGone: null,
        text: 'Waters the ferns',
        gist: 'ferns',
        topic: 'garden',
        triggers: ['fern'],
        subject: 'self',
        provenance: 'owner',
        untilMs: null,
        sourceStates: ['unknown'],
      },
      {
        version: 3,
        isErased: false,
        keyGone: null,
        text: 'Waters the ferns weekly',
        gist: 'ferns',
        topic: 'garden',
        triggers: ['fern'],
        subject: 'self',
        provenance: 'owner',
        untilMs: null,
        sourceStates: [],
      },
    ],
    what: ['memory-version-source'],
  },
] as const)('#collectMemoryMismatches reports $name', (entry) => {
  const ctx = setupTest();

  const mismatches = ctx.collect(
    {
      refusals: [],
      inaccessible: [],
      items: [
        {
          itemID: 'item-1',
          shortID: 'kfern',
          isForgotten: false,
          skippedVersions: 1,
          labelSequences: [],
          labelsGone: { removed: [], discarded: [], lost: [] },
          retired: null,
          pinned: { sequence: 4, atMs: 4000, isPinned: true },
          versions: [
            {
              version: 2,
              sequence: 2,
              atMs: 2000,
              madeBy: 'owner',
              words: { isByOwner: true, isOwn: true, model: null },
              subject: 'self',
              untilMs: null,
              citedSequences: [1, 5],
              quotes: [],
              content: {
                kind: 'present',
                text: 'Waters the ferns',
                gist: 'ferns',
                topic: 'garden',
                triggers: ['fern'],
              },
            },
            {
              version: 3,
              sequence: 3,
              atMs: 3000,
              madeBy: 'owner',
              words: { isByOwner: true, isOwn: true, model: null },
              subject: 'self',
              untilMs: null,
              citedSequences: [],
              quotes: [],
              content: {
                kind: 'present',
                text: 'Waters the ferns weekly',
                gist: 'ferns',
                topic: 'garden',
                triggers: ['fern'],
              },
            },
          ],
        },
      ],
    },
    [
      {
        itemID: 'item-1',
        shortID: 'kfern',
        isPinned: true,
        isRetired: false,
        versions: entry.versions ?? [
          {
            version: 2,
            isErased: false,
            keyGone: null,
            text: 'Waters the ferns',
            gist: 'ferns',
            topic: 'garden',
            triggers: ['fern'],
            subject: 'self',
            provenance: 'owner',
            untilMs: null,
            sourceStates: ['present'],
          },
          {
            version: 3,
            isErased: false,
            keyGone: null,
            text: 'Waters the ferns weekly',
            gist: 'ferns',
            topic: 'garden',
            triggers: ['fern'],
            subject: 'self',
            provenance: 'owner',
            untilMs: null,
            sourceStates: [],
          },
        ],
        ...entry.staged,
      },
    ],
    [
      {
        item_id: 'item-1',
        short_id: 'kfern',
        state: 'active',
        version: 3,
        is_pinned: 1,
        subject: null,
        until: null,
        ...entry.row,
      },
    ],
    new Set([1]),
  );

  expect(mismatches).toStrictEqual(
    entry.what.map((what) => ({ what, detail: expect.stringContaining('item-1') })),
  );
});

test('#collectMemoryMismatches reads a version v1 forgot as matching only an erased staged version', () => {
  const ctx = setupTest();

  const mismatches = ctx.collect(
    {
      refusals: [],
      inaccessible: [],
      items: [
        {
          itemID: 'item-2',
          shortID: 'kgone',
          isForgotten: true,
          skippedVersions: 0,
          labelSequences: [],
          labelsGone: { removed: [], discarded: [], lost: [] },
          retired: null,
          pinned: null,
          versions: [
            {
              version: 1,
              sequence: 2,
              atMs: 2000,
              madeBy: 'owner',
              words: { isByOwner: true, isOwn: true, model: null },
              subject: 'self',
              untilMs: null,
              citedSequences: [],
              quotes: [],
              content: { kind: 'gone', gone: 'forgotten' },
            },
          ],
        },
      ],
    },
    [
      {
        itemID: 'item-2',
        shortID: 'kgone',
        isPinned: false,
        isRetired: false,
        versions: [
          {
            version: 1,
            isErased: false,
            keyGone: null,
            text: 'Hides the key',
            gist: '',
            topic: '',
            triggers: [],
            subject: 'self',
            provenance: 'owner',
            untilMs: null,
            sourceStates: [],
          },
        ],
      },
    ],
    [
      {
        item_id: 'item-2',
        short_id: 'kgone',
        state: 'forgotten',
        version: 1,
        is_pinned: 1,
        subject: null,
        until: null,
      },
    ],
    new Set(),
  );

  expect(mismatches).toStrictEqual([
    {
      what: 'memory-item-state',
      detail: 'v1 memory item item-2 is forgotten in v1 and active staged',
    },
    {
      what: 'memory-version-gone',
      detail: 'v1 memory item item-2 version 1 is forgotten in v1 and present staged',
    },
  ]);
});

test('#collectMemoryMismatches reports a staged item whose final state differs from the v1 item row', () => {
  const ctx = setupTest();

  const mismatches = ctx.collect(
    {
      refusals: [],
      inaccessible: [],
      items: [
        {
          itemID: 'item-3',
          shortID: 'khose',
          isForgotten: false,
          skippedVersions: 0,
          labelSequences: [],
          labelsGone: { removed: [], discarded: [], lost: [] },
          retired: { sequence: 4, atMs: 4000, isByOwner: true, isLapse: false },
          pinned: null,
          versions: [
            {
              version: 1,
              sequence: 2,
              atMs: 2000,
              madeBy: 'owner',
              words: { isByOwner: true, isOwn: true, model: null },
              subject: 'self',
              untilMs: null,
              citedSequences: [],
              quotes: [],
              content: {
                kind: 'present',
                text: 'Coils the hose',
                gist: '',
                topic: '',
                triggers: [],
              },
            },
          ],
        },
      ],
    },
    [
      {
        itemID: 'item-3',
        shortID: 'khose',
        isPinned: false,
        isRetired: true,
        versions: [
          {
            version: 1,
            isErased: false,
            keyGone: null,
            text: 'Coils the hose',
            gist: '',
            topic: '',
            triggers: [],
            subject: 'self',
            provenance: 'owner',
            untilMs: null,
            sourceStates: [],
          },
        ],
      },
    ],
    [
      {
        item_id: 'item-3',
        short_id: 'khose',
        state: 'active',
        version: 1,
        is_pinned: 0,
        subject: null,
        until: null,
      },
    ],
    new Set(),
  );

  expect(mismatches).toStrictEqual([
    {
      what: 'memory-item-state',
      detail: 'v1 memory item item-3 is active in v1 and retired staged',
    },
  ]);
});

test('#collectMemoryMismatches reports a version staged as lost that v1 discarded', () => {
  const ctx = setupTest();

  const mismatches = ctx.collect(
    {
      refusals: [],
      inaccessible: [],
      items: [
        {
          itemID: 'item-4',
          shortID: 'kpond',
          isForgotten: false,
          skippedVersions: 0,
          labelSequences: [],
          labelsGone: { removed: [], discarded: [], lost: [] },
          retired: null,
          pinned: null,
          versions: [
            {
              version: 1,
              sequence: 2,
              atMs: 2000,
              madeBy: 'owner',
              words: { isByOwner: true, isOwn: true, model: null },
              subject: 'self',
              untilMs: null,
              citedSequences: [],
              quotes: [],
              content: { kind: 'gone', gone: 'discarded' },
            },
            {
              version: 2,
              sequence: 4,
              atMs: 4000,
              madeBy: 'owner',
              words: { isByOwner: true, isOwn: true, model: null },
              subject: 'self',
              untilMs: null,
              citedSequences: [],
              quotes: [],
              content: {
                kind: 'present',
                text: 'Tops up the pond',
                gist: '',
                topic: '',
                triggers: [],
              },
            },
          ],
        },
      ],
    },
    [
      {
        itemID: 'item-4',
        shortID: 'kpond',
        isPinned: false,
        isRetired: false,
        versions: [
          {
            version: 1,
            isErased: true,
            keyGone: 'lost',
            text: null,
            gist: null,
            topic: null,
            triggers: null,
            subject: 'self',
            provenance: 'owner',
            untilMs: null,
            sourceStates: [],
          },
          {
            version: 2,
            isErased: false,
            keyGone: null,
            text: 'Tops up the pond',
            gist: '',
            topic: '',
            triggers: [],
            subject: 'self',
            provenance: 'owner',
            untilMs: null,
            sourceStates: [],
          },
        ],
      },
    ],
    [
      {
        item_id: 'item-4',
        short_id: 'kpond',
        state: 'active',
        version: 2,
        is_pinned: 0,
        subject: null,
        until: null,
      },
    ],
    new Set(),
  );

  expect(mismatches).toStrictEqual([
    {
      what: 'memory-version-gone',
      detail: 'v1 memory item item-4 version 1 is discarded in v1 and lost staged',
    },
  ]);
});

test('#collectMemoryMismatches reports a left-out item that staged events', () => {
  const ctx = setupTest();

  const mismatches = ctx.collect(
    {
      refusals: [],
      items: [],
      inaccessible: [
        {
          itemID: 'item-5',
          shortID: 'kgate',
          version: 2,
          gone: 'lost',
          versionRows: 2,
          labelRows: 0,
        },
      ],
    },
    [
      {
        itemID: 'item-5',
        shortID: 'kgate',
        isPinned: false,
        isRetired: false,
        versions: [
          {
            version: 1,
            isErased: false,
            keyGone: null,
            text: 'Oils the gate',
            gist: '',
            topic: '',
            triggers: [],
            subject: 'self',
            provenance: 'owner',
            untilMs: null,
            sourceStates: [],
          },
        ],
      },
    ],
    [],
    new Set(),
  );

  expect(mismatches).toStrictEqual([
    { what: 'memory-item-left-out', detail: 'v1 memory item item-5 is left out but staged' },
  ]);
});
