import { expect, test } from 'bun:test';
import { collectNotebookPlan } from './collect-notebook-plan';
import { buildV1NotebookSource } from './test-utils/build-v1-notebook-source';
import type { V1NotebookSource } from './types';

test.each([
  {
    code: 'note-forget-open',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      notes: source.notes.map((note) => ({ ...note, state: 'forgetting' })),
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
    code: 'note-version-lost',
    change: (source: V1NotebookSource): V1NotebookSource => ({
      ...source,
      records: source.records.map((record) =>
        record.sequence === 1 ? { ...record, sealed: { kind: 'unreadable' } } : record,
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
