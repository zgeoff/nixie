import { expect, test } from 'bun:test';
import { buildMockScene } from '../test-utils/build-mock-scene.ts';
import { createDrawingFeed } from './create-drawing-feed.ts';

function setupTest() {
  const held = {
    shownID: 'shown-1',
    url: 'https://tides.example/a',
    status: 200,
    type: 'text/plain',
    body: 'high',
    fetchedAt: '2030-01-01T00:00:00.000Z',
  };

  return createDrawingFeed({ scene: buildMockScene(), theme: 'light', data: [held] });
}

test('it answers a page with what nixie fetched before', async () => {
  const ctx = setupTest();

  const answer = await ctx.feed.readData('shown-1', 'https://tides.example/a');

  expect(answer).toStrictEqual({
    kind: 'whole',
    status: 200,
    type: 'text/plain',
    body: 'high',
    fetchedAt: '2030-01-01T00:00:00.000Z',
  });
});

test('it has nothing for another page, whatever address it asks for', async () => {
  const ctx = setupTest();

  const answer = await ctx.feed.readData('shown-2', 'https://tides.example/a');

  expect(answer).toStrictEqual({ kind: 'refused', code: 'NOT_READY' });
});

test('it keeps what the pages report', () => {
  const ctx = setupTest();

  ctx.feed.reportError({ shownID: 'shown-1', revision: 1 }, 'tide is not defined');

  expect(ctx.errors).toStrictEqual([{ shownID: 'shown-1', message: 'tide is not defined' }]);
});
