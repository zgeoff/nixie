import { expect, test } from 'bun:test';
import { pickPictureName } from './pick-picture-name.ts';

test.each([
  ['https://tides.test/charts/spring.webp', 'image/png', 'spring.png'],
  ['https://tides.test/low%20water.jpg?size=2', 'image/jpeg', 'low water.jpg'],
  ['https://tides.test/chart', 'image/png', 'chart.png'],
  ['https://tides.test/', 'image/jpeg', 'picture.jpg'],
  ['https://tides.test/%E0%A4%A', 'image/png', '%E0%A4%A.png'],
] as const)('it names the picture at %s of type %s %p', (url, mediaType, name) => {
  expect(pickPictureName(url, mediaType)).toBe(name);
});
