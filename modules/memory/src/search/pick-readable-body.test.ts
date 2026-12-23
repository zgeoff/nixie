import { expect, test } from 'bun:test';
import { pickReadableBody } from './pick-readable-body.ts';

test('it gives the body of a version that reads', () => {
  const body = {
    text: 'Prefers tea',
    gist: '',
    topic: '',
    triggers: ['tea'],
    subject: 'owner' as const,
    untilMs: null,
    sources: [],
  };

  expect(pickReadableBody('memory.item-written', { body })).toStrictEqual(body);
});

test('it gives null for a version that does not read', () => {
  expect(pickReadableBody('memory.item-written', { body: { text: 4 } })).toStrictEqual(null);
});
