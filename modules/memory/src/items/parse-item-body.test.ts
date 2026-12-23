import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseItemBody } from './parse-item-body.ts';

test('it reads the body of a version, and drops a field it does not know', () => {
  const body = {
    text: 'The well freezes in January',
    gist: 'the well',
    topic: 'home/garden',
    triggers: ['well'],
    subject: 'owner' as const,
    untilMs: null,
  };

  const parsed = parseItemBody('memory.item-written', {
    body: { ...body, sources: [{ type: 'garden.bed', id: 'bed-1', stale: true }], stale: true },
    stale: true,
  });

  expect(parsed).toStrictEqual({ ...body, sources: [{ type: 'garden.bed', id: 'bed-1' }] });
});

test.each([
  ['memory.item-written', {}, 'body'],
  ['memory.item-written', { body: { gist: '' } }, 'body.text'],
  [
    'memory.item-edited',
    {
      body: {
        text: 'Prefers tea',
        gist: '',
        topic: '',
        triggers: ['tea', 4],
        subject: 'owner',
        untilMs: null,
        sources: [],
      },
    },
    'body.triggers.1',
  ],
  [
    'memory.item-edited',
    {
      body: {
        text: 'Prefers tea',
        gist: '',
        topic: '',
        triggers: [],
        subject: 'owner',
        untilMs: null,
        sources: [{ type: 'garden.bed', id: '' }],
      },
    },
    'body.sources.0.id',
  ],
])('it refuses %s with %o, and names the field', (kind, payload, field) => {
  expect(() => parseItemBody(kind, payload)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
