import { expect, test } from 'bun:test';
import { text } from '../messages/own-types.ts';
import { buildMessage } from './build-message.ts';

test('it builds a message that its own type knows', () => {
  const message = buildMessage({ declaredBy: text, value: { text: 'Rain due' } });

  expect({ isText: text.is(message), from: message.from }).toStrictEqual({
    isText: true,
    from: { kind: 'feature', name: 'garden' },
  });
});

test('it builds a message whose type has gone', () => {
  const message = buildMessage({ declaredBy: null, value: { text: 'Rain due' } });

  expect(text.is(message)).toBeFalse();
});
