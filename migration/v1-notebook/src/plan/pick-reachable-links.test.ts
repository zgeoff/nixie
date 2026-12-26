import { expect, test } from 'bun:test';
import { buildV1NotebookSource } from '../test-utils/build-v1-notebook-source';
import { collectNotebookPlan } from './collect-notebook-plan';
import { pickReachableLinks } from './pick-reachable-links';

function setupTest(isForgotten = false) {
  const link = { fromNoteID: 'note-1', type: 'related', atMs: 1_800_000_060_000 };

  return collectNotebookPlan(
    buildV1NotebookSource(
      [
        {
          noteID: 'note-1',
          shortID: 'pondliner1',
          isForgotten,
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
        { ...link, to: { memory: 'memory-1' }, reason: 'the receipt' },
        { ...link, to: { memory: 'memory-2' }, reason: 'the size' },
      ],
    ),
  );
}

test('it leaves out a link to a memory that did not come, and keeps its record with the note', () => {
  const plan = pickReachableLinks(setupTest(), {
    memory: new Set(['memory-2']),
    moment: new Set(),
  });

  expect({
    links: plan.links.map((link) => link.to),
    records: plan.notes.map((note) => note.excludedLinkSequences),
    excluded: plan.excluded,
  }).toStrictEqual({
    links: [{ kind: 'memory', itemID: 'memory-1' }],
    records: [[3]],
    excluded: [{ table: 'notebook_links', rows: 1, reason: expect.stringContaining('memories') }],
  });
});

test('it changes nothing when every memory came', () => {
  const plan = setupTest();

  expect(pickReachableLinks(plan, { memory: new Set(), moment: new Set() })).toStrictEqual(plan);
});

test('it counts no left-out row for a link of a note v1 forgot, which has none', () => {
  const plan = pickReachableLinks(setupTest(true), {
    memory: new Set(['memory-2']),
    moment: new Set(),
  });

  expect(plan.excluded).toStrictEqual([]);
});
