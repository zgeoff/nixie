import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildV1NotebookSource } from '../test-utils/build-v1-notebook-source';
import type { V1NotebookSource } from '../types';
import { collectNotebookPlan } from './collect-notebook-plan';

test.each([
  {
    code: 'note-forget-open',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      notes: source.notes.map((note) => ({ ...note, state: 'forgetting' })),
    }),
  },
  {
    code: 'note-versions-broken',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      versions: [...source.versions, { note_id: 'no-such-note', version: 1, seq: 1 }],
    }),
  },
  {
    code: 'note-retire-scheduled',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      notes: source.notes.map((note) => ({ ...note, retire_at: 1_900_000_000_000 })),
    }),
  },
  {
    code: 'note-versions-broken',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      notes: source.notes.map((note) => ({ ...note, version: 3 })),
    }),
  },
  {
    code: 'note-privacy-mismatch',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      notes: source.notes.map((note) => ({ ...note, is_private: 1 })),
    }),
  },
  {
    code: 'note-retire-unexplained',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      notes: source.notes.map((note) => ({ ...note, retired_at: 1_900_000_000_000 })),
    }),
  },
  {
    code: 'note-version-damaged',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      records: source.records.map((record) =>
        record.sequence === 1 ? { ...record, sealed: { kind: 'unreadable' } } : record,
      ),
    }),
  },
  {
    code: 'note-version-contradictory',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      records: source.records.map((record) =>
        record.sequence === 1 ? { ...record, sealed: { kind: 'discarded' } } : record,
      ),
    }),
  },
  {
    code: 'note-forget-incomplete',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      notes: source.notes.map((note) => ({ ...note, state: 'forgotten', is_private: 0 })),
      links: [],
    }),
  },
  {
    code: 'link-item-unsupported',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      links: source.links.map((link) => ({ ...link, from_item: 2 })),
    }),
  },
  {
    code: 'link-target-missing',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      links: source.links.map((link) => ({ ...link, target_kind: 'event', target_id: '99' })),
    }),
  },
  {
    code: 'link-reason-lost',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      records: source.records.map((record) =>
        record.kind === 'notebook.linked' ? { ...record, sealed: { kind: 'forgotten' } } : record,
      ),
    }),
  },
  {
    code: 'link-record-mismatch',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      links: source.links.map((link) => ({ ...link, type: 'related' })),
    }),
  },
  {
    code: 'link-record-mismatch',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      links: source.links.map((link) => ({ ...link, target_id: '2' })),
    }),
  },
  {
    code: 'link-record-reused',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      links: [
        ...source.links,
        ...source.links.map((link) => ({ ...link, target_id: '2', created_at: 1_800_000_180_000 })),
      ],
    }),
  },
  {
    code: 'note-version-too-long',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      records: source.records.map((record) =>
        record.sequence === 2
          ? {
              ...record,
              sealed: { kind: 'open', fields: { title: 'x'.repeat(201), body: '', tags: [] } },
            }
          : record,
      ),
    }),
  },
  {
    code: 'note-version-too-long',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      records: source.records.map((record) =>
        record.sequence === 2
          ? {
              ...record,
              sealed: {
                kind: 'open',
                fields: { title: 'Pond liner', body: 'x'.repeat(20_001), tags: [] },
              },
            }
          : record,
      ),
    }),
  },
  {
    code: 'note-version-too-long',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      records: source.records.map((record) =>
        record.sequence === 2
          ? {
              ...record,
              sealed: {
                kind: 'open',
                fields: { title: 'Pond liner', body: '', tags: ['x'.repeat(51)] },
              },
            }
          : record,
      ),
    }),
  },
  {
    code: 'note-version-too-long',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      records: source.records.map((record) =>
        record.sequence === 2
          ? {
              ...record,
              sealed: {
                kind: 'open',
                fields: {
                  title: 'Pond liner',
                  body: '',
                  tags: Array.from({ length: 21 }, (_, index) => `tag${index}`),
                },
              },
            }
          : record,
      ),
    }),
  },
  {
    code: 'link-reason-too-long',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      records: source.records.map((record) =>
        record.kind === 'notebook.linked'
          ? { ...record, sealed: { kind: 'open', fields: { reason: 'x'.repeat(501) } } }
          : record,
      ),
    }),
  },
  {
    code: 'notebook-record-unexplained',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      records: [
        ...source.records,
        {
          sequence: 9,
          recorded_at: 1_800_000_000_000,
          kind: 'notebook.note_pinned',
          content_source: null,
          payload: '{}',
          sealed: { kind: 'unsealed' },
        },
      ],
    }),
  },
])('#collectNotebookPlan refuses with $code', (row) => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
          {
            atMs: 1_800_000_060_000,
            isByOwner: false,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Four by three.',
            tags: [],
          },
        ],
      },
    ],
    [
      {
        fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        to: { event: 1 },
        type: 'cites',
        reason: 'the first measurement',
        atMs: 1_800_000_120_000,
      },
    ],
  );

  const plan = collectNotebookPlan(row.change(source));

  expect(plan.refusals).toStrictEqual([{ code: row.code, detail: expect.any(String) }]);
});

test('#collectNotebookPlan leaves out links to v1 memories and says so', () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
        ],
      },
    ],
    [],
  );

  const plan = collectNotebookPlan({
    ...source,
    links: [
      {
        from_note_id: 'aaaaaaaa-0000-4000-8000-000000000001',
        from_item: 0,
        target_kind: 'memory',
        target_id: 'memory-1',
        type: 'related',
        reason_seq: null,
        created_at: 1_800_000_060_000,
      },
    ],
  });

  expect({ refusals: plan.refusals, links: plan.links, excluded: plan.excluded }).toStrictEqual({
    refusals: [],
    links: [],
    excluded: [{ table: 'notebook_links', rows: 1, reason: expect.any(String) }],
  });
});

test('#collectNotebookPlan counts the v1 read marks it drops', () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
        ],
      },
    ],
    [],
  );

  const plan = collectNotebookPlan({
    ...source,
    notes: [
      {
        note_id: 'aaaaaaaa-0000-4000-8000-000000000001',
        short_id: 'pondliner1',
        state: 'active',
        version: 1,
        text_seq: 1,
        is_private: 0,
        read_at: 1_800_000_060_000,
        owner_opened_at: null,
        retired_at: null,
        retire_at: null,
      },
    ],
  });

  expect(plan.readMarksDropped).toBe(1);
});

test('#collectNotebookPlan refuses a note whose ID is another note short ID', () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
        ],
      },
      {
        noteID: 'pondliner1',
        shortID: 'hiddenpump',
        versions: [
          {
            atMs: 1_800_000_060_000,
            isByOwner: false,
            isPrivate: true,
            title: 'Pond pump',
            body: 'Solar.',
            tags: [],
          },
        ],
      },
    ],
    [],
  );

  const plan = collectNotebookPlan(source);

  expect(plan.refusals).toStrictEqual([
    { code: 'note-id-collision', detail: expect.stringContaining('pondliner1') },
  ]);
});

test('#collectNotebookPlan keeps the record of a left-out link with its note, to erase on forget', () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
        ],
      },
    ],
    [
      {
        fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        to: { memory: 'memory-1' },
        type: 'related',
        reason: 'the receipt',
        atMs: 1_800_000_060_000,
      },
    ],
  );

  const plan = collectNotebookPlan(source);

  expect({
    refusals: plan.refusals,
    excludedLinkSequences: plan.notes.map((note) => note.excludedLinkSequences),
  }).toStrictEqual({ refusals: [], excludedLinkSequences: [[2]] });
});

test('#collectNotebookPlan refuses a left-out link whose record is another link record', () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
        ],
      },
    ],
    [
      {
        fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        to: { memory: 'memory-1' },
        type: 'related',
        reason: 'the receipt',
        atMs: 1_800_000_060_000,
      },
    ],
  );

  const plan = collectNotebookPlan({
    ...source,
    links: [
      {
        from_note_id: 'aaaaaaaa-0000-4000-8000-000000000001',
        from_item: 0,
        target_kind: 'memory',
        target_id: 'memory-2',
        type: 'related',
        reason_seq: 2,
        created_at: 1_800_000_060_000,
      },
    ],
  });

  expect(plan.refusals).toStrictEqual([
    { code: 'link-record-mismatch', detail: expect.any(String) },
  ]);
});

test('#collectNotebookPlan explains the read, private-open, unretire and unlink records v1 writes in use', () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: true,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
        ],
        retiredAtMs: 1_800_000_010_000,
      },
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
        shortID: 'pondpump01',
        versions: [
          {
            atMs: 1_800_000_020_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond pump',
            body: 'Solar.',
            tags: [],
          },
        ],
      },
    ],
    [
      {
        fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000002',
        to: { note: 'aaaaaaaa-0000-4000-8000-000000000001' },
        type: 'related',
        reason: 'same pond',
        atMs: 1_800_000_030_000,
      },
    ],
  );

  const note = 'aaaaaaaa-0000-4000-8000-000000000001';

  const link = {
    from: 'aaaaaaaa-0000-4000-8000-000000000002',
    to: { note },
    type: 'related',
  };

  const plan = collectNotebookPlan({
    ...source,
    notes: source.notes.map((row) => (row.note_id === note ? { ...row, retired_at: null } : row)),
    links: [],
    records: [
      ...source.records,
      {
        sequence: 5,
        recorded_at: 1_800_000_040_000,
        kind: 'notebook.note_read',
        content_source: null,
        payload: JSON.stringify({ note }),
        sealed: { kind: 'unsealed' },
      },
      {
        sequence: 6,
        recorded_at: 1_800_000_050_000,
        kind: 'notebook.private_opened',
        content_source: 'owner',
        payload: JSON.stringify({ note }),
        sealed: { kind: 'unsealed' },
      },
      {
        sequence: 7,
        recorded_at: 1_800_000_060_000,
        kind: 'notebook.note_unretired',
        content_source: null,
        payload: JSON.stringify({ note }),
        sealed: { kind: 'unsealed' },
      },
      {
        sequence: 8,
        recorded_at: 1_800_000_070_000,
        kind: 'notebook.unlinked',
        content_source: null,
        payload: JSON.stringify(link),
        sealed: { kind: 'unsealed' },
      },
    ],
    headSequence: 8,
  });

  expect({
    refusals: plan.refusals,
    readMarksDropped: plan.readMarksDropped,
    links: plan.links,
    retired: plan.notes.map((imported) => imported.retirement),
  }).toStrictEqual({
    refusals: [],
    readMarksDropped: 2,
    links: [],
    retired: [null, null],
  });
});

test('#collectNotebookPlan refuses a read record whose payload has more than the note', () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
        ],
      },
    ],
    [],
  );

  const plan = collectNotebookPlan({
    ...source,
    records: [
      ...source.records,
      {
        sequence: 2,
        recorded_at: 1_800_000_040_000,
        kind: 'notebook.note_read',
        content_source: null,
        payload: JSON.stringify({ note: 'aaaaaaaa-0000-4000-8000-000000000001', extra: 1 }),
        sealed: { kind: 'unsealed' },
      },
    ],
    headSequence: 2,
  });

  expect(plan.refusals).toStrictEqual([
    { code: 'notebook-record-unexplained', detail: expect.stringContaining('2') },
  ]);
});

test('#collectNotebookPlan explains the older record of a pair v1 linked twice as superseded', () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
        ],
      },
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
        shortID: 'pondpump01',
        versions: [
          {
            atMs: 1_800_000_020_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond pump',
            body: 'Solar.',
            tags: [],
          },
        ],
      },
    ],
    [
      {
        fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000002',
        to: { note: 'aaaaaaaa-0000-4000-8000-000000000001' },
        type: 'related',
        reason: 'same pond',
        atMs: 1_800_000_030_000,
      },
      {
        fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000002',
        to: { note: 'aaaaaaaa-0000-4000-8000-000000000001' },
        type: 'related',
        reason: 'sized to the liner',
        atMs: 1_800_000_040_000,
      },
    ],
  );

  const plan = collectNotebookPlan({ ...source, links: source.links.slice(1) });

  expect({
    refusals: plan.refusals,
    reasons: plan.links.map((link) => link.reason),
    copies: plan.notes.map((note) => note.excludedLinkSequences),
  }).toStrictEqual({
    refusals: [],
    reasons: ['sized to the liner'],
    copies: [[], [3]],
  });
});

test('#collectNotebookPlan imports a link to a note v1 later forgot as erased, and erases its history', () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
        ],
        isForgotten: true,
      },
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
        shortID: 'pondpump01',
        versions: [
          {
            atMs: 1_800_000_020_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond pump',
            body: 'Solar.',
            tags: [],
          },
        ],
      },
    ],
    [
      {
        fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000002',
        to: { note: 'aaaaaaaa-0000-4000-8000-000000000001' },
        type: 'related',
        reason: 'same pond',
        atMs: 1_800_000_030_000,
      },
    ],
  );

  const plan = collectNotebookPlan(source);

  expect({
    refusals: plan.refusals,
    links: plan.links.map((link) => ({ reason: link.reason, isForgotten: link.isForgotten })),
    historyToErase: plan.historyToErase,
  }).toStrictEqual({
    refusals: [],
    links: [{ reason: null, isForgotten: true }],
    historyToErase: [3],
  });
});

test.each([
  { kind: 'notebook.note_forgetting', fields: { version: 1, by: 'assistant' } },
  { kind: 'notebook.note_forgetting', fields: { version: 1 } },
  { kind: 'notebook.note_forgotten', fields: { shortID: 'pondliner1', by: 'user' } },
  { kind: 'notebook.note_forgotten', fields: { shortID: 'pondliner1' } },
])('#collectNotebookPlan explains a $kind record of a forgotten note shaped $fields', (example) => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
        ],
        isForgotten: true,
      },
    ],
    [],
  );

  const plan = collectNotebookPlan({
    ...source,
    records: [
      ...source.records,
      {
        sequence: 2,
        recorded_at: 1_800_000_040_000,
        kind: example.kind,
        content_source: null,
        payload: JSON.stringify({
          note: 'aaaaaaaa-0000-4000-8000-000000000001',
          ...example.fields,
        }),
        sealed: { kind: 'unsealed' },
      },
    ],
    headSequence: 2,
  });

  expect(plan.refusals).toStrictEqual([]);
});

test.each([
  { kind: 'notebook.note_forgetting', fields: { version: 0, by: 'user' } },
  { kind: 'notebook.note_forgetting', fields: { by: 'user' } },
  { kind: 'notebook.note_forgotten', fields: { shortID: 'pondliner1', by: 'someone' } },
  { kind: 'notebook.note_read', fields: { by: 'user' } },
])('#collectNotebookPlan refuses a $kind record shaped $fields', (example) => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
        ],
        isForgotten: true,
      },
    ],
    [],
  );

  const plan = collectNotebookPlan({
    ...source,
    records: [
      ...source.records,
      {
        sequence: 2,
        recorded_at: 1_800_000_040_000,
        kind: example.kind,
        content_source: null,
        payload: JSON.stringify({
          note: 'aaaaaaaa-0000-4000-8000-000000000001',
          ...example.fields,
        }),
        sealed: { kind: 'unsealed' },
      },
    ],
    headSequence: 2,
  });

  expect(plan.refusals).toStrictEqual([
    { code: 'notebook-record-unexplained', detail: expect.stringContaining('2') },
  ]);
});

test.each([
  { name: 'from the whole note', item: undefined },
  { name: 'from an item of the note', item: 2 },
])('#collectNotebookPlan explains a link $name that v1 linked and then unlinked', (example) => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
        ],
      },
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
        shortID: 'pondpump01',
        versions: [
          {
            atMs: 1_800_000_020_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond pump',
            body: 'Solar.',
            tags: [],
          },
        ],
      },
    ],
    [],
  );

  const link = {
    from: 'aaaaaaaa-0000-4000-8000-000000000002',
    item: example.item,
    to: { note: 'aaaaaaaa-0000-4000-8000-000000000001' },
    type: 'related',
  };

  const plan = collectNotebookPlan({
    ...source,
    records: [
      ...source.records,
      {
        sequence: 3,
        recorded_at: 1_800_000_030_000,
        kind: 'notebook.linked',
        content_source: null,
        payload: JSON.stringify(link),
        sealed: { kind: 'unsealed' },
      },
      {
        sequence: 4,
        recorded_at: 1_800_000_040_000,
        kind: 'notebook.unlinked',
        content_source: null,
        payload: JSON.stringify(link),
        sealed: { kind: 'unsealed' },
      },
    ],
    headSequence: 4,
  });

  expect({ refusals: plan.refusals, links: plan.links }).toStrictEqual({ refusals: [], links: [] });
});

test.each<{ relinked: string; item: number; keptRow: number; codes: string[] }>([
  { relinked: 'an item linked twice to a memory', item: 1, keptRow: 1, codes: [] },
  {
    relinked: 'a pair whose row names the older record',
    item: 0,
    keptRow: 0,
    codes: ['notebook-record-unexplained'],
  },
])('#collectNotebookPlan accounts for $relinked', (relink) => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
        ],
      },
    ],
    [
      {
        fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        to: { memory: 'memory-1' },
        type: 'related',
        reason: 'first thought',
        atMs: 1_800_000_030_000,
      },
      {
        fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        to: { memory: 'memory-1' },
        type: 'related',
        reason: 'second thought',
        atMs: 1_800_000_040_000,
      },
    ],
  );

  const records = source.records.map((record) =>
    record.kind === 'notebook.linked' && relink.item !== 0
      ? {
          ...record,
          payload: JSON.stringify({ ...JSON.parse(record.payload), item: relink.item }),
        }
      : record,
  );

  const row = source.links[relink.keptRow];

  const plan = collectNotebookPlan({
    ...source,
    records,
    links: row === undefined ? [] : [{ ...row, from_item: relink.item }],
  });

  expect(plan.refusals.map((refusal) => refusal.code)).toStrictEqual(relink.codes);
});

test('#collectNotebookPlan leaves out a kept note whose newest text is lost, and refuses nothing', () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
        ],
      },
    ],
    [],
  );

  const [written] = source.records;

  invariant(written !== undefined, 'the note has its written record');

  const plan = collectNotebookPlan({
    ...source,
    records: [{ ...written, sealed: { kind: 'lost' } }],
  });

  expect({
    refusals: plan.refusals,
    notes: plan.notes,
    excluded: plan.excluded.map((entry) => ({ table: entry.table, rows: entry.rows })),
  }).toStrictEqual({
    refusals: [],
    notes: [],
    excluded: [
      { table: 'notebook_notes', rows: 1 },
      { table: 'notebook_versions', rows: 1 },
    ],
  });
});

test('#collectNotebookPlan starts a kept note at the version after its lost one, and keeps the skipped records for its forget', () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
          {
            atMs: 1_800_000_100_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Four by three.',
            tags: [],
          },
        ],
      },
    ],
    [],
  );

  const [written, edited] = source.records;

  invariant(written !== undefined && edited !== undefined, 'the note has its two version records');

  const plan = collectNotebookPlan({
    ...source,
    records: [{ ...written, sealed: { kind: 'lost' } }, edited],
  });

  expect({
    refusals: plan.refusals,
    notes: plan.notes.map((note) => ({
      versions: note.versions.map((version) => version.version),
      skipped: note.skippedVersionSequences,
    })),
  }).toStrictEqual({ refusals: [], notes: [{ versions: [2], skipped: [1] }] });
});

test('#collectNotebookPlan keeps a link whose reason was lost, with no reason, and marks it', () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
        ],
      },
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000002',
        shortID: 'pondpump02',
        versions: [
          {
            atMs: 1_800_000_100_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond pump',
            body: 'Solar.',
            tags: [],
          },
        ],
      },
    ],
    [
      {
        fromNoteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        to: { note: 'aaaaaaaa-0000-4000-8000-000000000002' },
        type: 'related',
        reason: 'the pump sits on the liner',
        atMs: 1_800_000_200_000,
      },
    ],
  );

  const linked = source.records.find((record) => record.kind === 'notebook.linked');

  invariant(linked !== undefined, 'the link has its record');

  const plan = collectNotebookPlan({
    ...source,
    records: [
      ...source.records.filter((record) => record !== linked),
      { ...linked, sealed: { kind: 'lost' } },
    ],
  });

  expect({
    refusals: plan.refusals,
    links: plan.links.map((link) => ({ reason: link.reason, isReasonLost: link.isReasonLost })),
  }).toStrictEqual({ refusals: [], links: [{ reason: null, isReasonLost: true }] });
});

test('#collectNotebookPlan imports a note v1 forgot as forgotten when its text is lost', () => {
  const source = buildV1NotebookSource(
    [
      {
        noteID: 'aaaaaaaa-0000-4000-8000-000000000001',
        shortID: 'pondliner1',
        versions: [
          {
            atMs: 1_800_000_000_000,
            isByOwner: true,
            isPrivate: false,
            title: 'Pond liner',
            body: 'Measure twice.',
            tags: [],
          },
        ],
        isForgotten: true,
      },
    ],
    [],
  );

  const [written] = source.records;

  invariant(written !== undefined, 'the note has its written record');

  const plan = collectNotebookPlan({
    ...source,
    records: [{ ...written, sealed: { kind: 'lost' } }],
  });

  expect({
    refusals: plan.refusals,
    notes: plan.notes.map((note) => ({ isForgotten: note.isForgotten, versions: note.versions })),
  }).toStrictEqual({
    refusals: [],
    notes: [
      {
        isForgotten: true,
        versions: [expect.objectContaining({ version: 1, content: null })],
      },
    ],
  });
});
