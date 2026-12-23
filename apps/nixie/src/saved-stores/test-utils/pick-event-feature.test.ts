import { expect, test } from 'bun:test';
import { pickEventFeature } from './pick-event-feature.ts';

test.each([
  ["a feature's own event", { kind: 'garden.planted', clear: {} }, 'garden'],
  [
    'the start of a call to its operation',
    { kind: 'kernel.action-started', clear: { operation: 'garden.plant' } },
    'garden',
  ],
  [
    'any other kernel event',
    { kind: 'kernel.held', clear: { operation: 'garden.plant' } },
    'kernel',
  ],
])('it names the feature of %s', (_case, event, feature) => {
  expect(pickEventFeature(event)).toStrictEqual(feature);
});
