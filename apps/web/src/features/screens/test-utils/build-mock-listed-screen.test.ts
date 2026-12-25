import { expect, test } from 'bun:test';
import { buildMockListedScreen, buildMockListedWidget } from './build-mock-listed-screen.ts';

test('#buildMockListedScreen builds a wall screen with the changes it is given', () => {
  expect(buildMockListedScreen({ name: 'Porch' })).toMatchObject({ kind: 'screen', name: 'Porch' });
});

test('#buildMockListedWidget builds a published widget with the changes it is given', () => {
  expect(buildMockListedWidget({ name: 'Moss' })).toMatchObject({
    publishedRevision: 1,
    name: 'Moss',
  });
});
