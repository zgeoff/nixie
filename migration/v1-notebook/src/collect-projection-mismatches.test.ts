import { expect, test } from 'bun:test';
import { collectProjectionMismatches } from './collect-projection-mismatches';
import { collectNotebookPlan } from './plan/collect-notebook-plan';
import { buildV1NotebookSource } from './test-utils/build-v1-notebook-source';

test.each([
  { name: 'the row v1 left', row: { version: 2, state: 'retired', isPrivate: 0 }, mismatches: 0 },
  { name: 'an older version', row: { version: 1, state: 'retired', isPrivate: 0 }, mismatches: 1 },
  { name: 'another state', row: { version: 2, state: 'active', isPrivate: 0 }, mismatches: 1 },
  { name: 'other privacy', row: { version: 2, state: 'retired', isPrivate: 1 }, mismatches: 1 },
  { name: 'no row', row: undefined, mismatches: 1 },
])('#collectProjectionMismatches reports a projected note with $name: $mismatches', (example) => {
  const plan = collectNotebookPlan(
    buildV1NotebookSource(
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
              atMs: 1_800_000_020_000,
              isByOwner: true,
              isPrivate: false,
              title: 'Pond liner',
              body: 'Measure three times.',
              tags: [],
            },
          ],
          retiredAtMs: 1_800_000_010_000,
          retiredAfterVersion: 1,
        },
      ],
      [],
    ),
  );

  const found = collectProjectionMismatches(plan.notes, [
    { noteID: 'aaaaaaaa-0000-4000-8000-000000000001', row: example.row },
  ]);

  expect(found).toBeArrayOfSize(example.mismatches);
});
