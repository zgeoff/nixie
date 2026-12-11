import { expect, test } from 'bun:test';
import { collectCitedEventIDs } from './collect-cited-event-ids';

test.each([
  { name: 'no photo', eventIDs: [4], image: undefined, expected: [4] },
  {
    name: 'a photo left out of eventIDs',
    eventIDs: [4],
    image: { messageSequence: 7, image: 1 },
    expected: [4, 7],
  },
  {
    name: 'a photo already in eventIDs',
    eventIDs: [7, 4],
    image: { messageSequence: 7, image: 2 },
    expected: [7, 4],
  },
])('it cites the events of a write with $name', (row) => {
  expect(collectCitedEventIDs(row.eventIDs, row.image)).toStrictEqual(row.expected);
});
