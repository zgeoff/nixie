import { expect, test } from 'bun:test';
import { buildSpanStateFromEvents } from './build-span-state-from-events';

test('it labels each edit with the beforeinput before it', () => {
  expect(
    buildSpanStateFromEvents([
      { event: 'beforeinput', inputType: 'insertText', selection: [0, 0] },
      { event: 'input', value: 'a' },
      { event: 'beforeinput', inputType: 'insertFromPaste', selection: [1, 1] },
      { event: 'input', value: 'a pear' },
    ]),
  ).toStrictEqual({
    spans: [
      { end: 1, source: 'typed', start: 0 },
      { end: 6, source: 'pasted', start: 1 },
    ],
    text: 'a pear',
  });
});

test('it makes the whole message typed for an input with no beforeinput before it', () => {
  expect(
    buildSpanStateFromEvents([
      { event: 'beforeinput', inputType: 'insertFromPaste', selection: [0, 0] },
      { event: 'input', value: 'a' },
      { event: 'input', value: 'ab' },
    ]),
  ).toStrictEqual({ spans: [{ end: 2, source: 'typed', start: 0 }], text: 'ab' });
});
