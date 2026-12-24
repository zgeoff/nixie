import { expect, test } from 'bun:test';
import { collectShownItems } from './collect-shown-items.ts';

test('it gives each module the items under its own name, and leaves out what no module draws', () => {
  const view = {
    namespace: 'garden',
    formatCount: (count: number) => `${count} beds`,
    View: () => null,
  };

  expect(
    collectShownItems(
      ['garden:bed-1@2', 'pond:frog-1@1', 'garden:bed@home@11'],
      [{ shownItems: view }, {}],
    ),
  ).toStrictEqual([
    {
      view,
      items: [
        { id: 'bed-1', version: 2 },
        { id: 'bed@home', version: 11 },
      ],
    },
  ]);
});

test('it gives a module nothing when the turn showed none of its items', () => {
  const view = { namespace: 'garden', formatCount: () => '', View: () => null };

  expect(collectShownItems(['pond:frog-1@1'], [{ shownItems: view }])).toStrictEqual([]);
});
