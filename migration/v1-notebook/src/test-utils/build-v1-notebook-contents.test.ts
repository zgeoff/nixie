import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import { readV1NotebookSource } from '../read-v1-notebook-source';
import type { V1NotebookSource } from '../types';
import { buildV1NotebookContents } from './build-v1-notebook-contents';
import { buildV1NotebookSource } from './build-v1-notebook-source';

function setupTest() {
  return {
    openSource: (data: V1NotebookSource) => {
      const created = createV1TestSource(buildV1NotebookContents(data));

      onTestFinished(() => {
        created.close();
      });

      return created.source;
    },
  };
}

test('it reads back the v1 rows it was built from, each sealed record unchecked', () => {
  const ctx = setupTest();

  const data = buildV1NotebookSource(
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
            tags: ['pond'],
          },
        ],
        retiredAtMs: 1_800_000_090_000,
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
    2,
  );

  const read = readV1NotebookSource(ctx.openSource(data));

  expect({
    notes: read.notes,
    versions: read.versions,
    links: read.links,
    headSequence: read.headSequence,
    sealed: read.records.map((record) => [record.sequence, record.kind, record.sealed]),
  }).toStrictEqual({
    notes: data.notes,
    versions: data.versions,
    links: data.links,
    headSequence: 4,
    sealed: [
      [2, 'notebook.note_written', { kind: 'unchecked' }],
      [3, 'notebook.note_retired', { kind: 'unsealed' }],
      [4, 'notebook.linked', { kind: 'unchecked' }],
    ],
  });
});
