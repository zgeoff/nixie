import { expect, test } from 'bun:test';
import { buildMockVersionEvent } from './build-mock-version-event.ts';

test('it builds an event with the version in its clear fields and the body in its data', () => {
  expect(
    buildMockVersionEvent({
      seq: 2,
      kind: 'garden.bed-edited',
      version: 2,
      body: { text: 'Beans.' },
    }),
  ).toMatchObject({
    eventID: 'event-2',
    seq: 2,
    kind: 'garden.bed-edited',
    subject: { type: 'garden.bed', id: 'bed-1' },
    clear: { versions: { change: 'edit', version: 2 } },
    data: { body: { text: 'Beans.' } },
  });
});
