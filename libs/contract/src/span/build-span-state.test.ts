import { expect, test } from 'bun:test';
import { buildSpanStateFromEvents } from '../test-utils/build-span-state-from-events';
import { buildPendingInput } from './build-pending-input';
import { buildSpanState } from './build-span-state';

test('it labels text typed after a paste as typed', () => {
  expect(
    buildSpanState(
      {
        spans: [
          { end: 6, source: 'typed', start: 0 },
          { end: 12, source: 'pasted', start: 6 },
        ],
        text: 'hello PASTED',
      },
      { selection: { backward: false, end: 12, start: 12 }, source: 'typed' },
      'hello PASTED world',
    ),
  ).toStrictEqual({
    spans: [
      { end: 6, source: 'typed', start: 0 },
      { end: 12, source: 'pasted', start: 6 },
      { end: 18, source: 'typed', start: 12 },
    ],
    text: 'hello PASTED world',
  });
});

test('it splits a pasted span that typing lands inside', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 6, source: 'pasted', start: 0 }], text: 'PASTED' },
      { selection: { backward: false, end: 3, start: 3 }, source: 'typed' },
      'PASxTED',
    ),
  ).toStrictEqual({
    spans: [
      { end: 3, source: 'pasted', start: 0 },
      { end: 4, source: 'typed', start: 3 },
      { end: 7, source: 'pasted', start: 4 },
    ],
    text: 'PASxTED',
  });
});

test('it labels a drop as dropped', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 6, source: 'typed', start: 0 }], text: 'hello ' },
      buildPendingInput({ inputType: 'insertFromDrop', selectionEnd: 6, selectionStart: 6 }),
      'hello garden',
    ),
  ).toStrictEqual({
    spans: [
      { end: 6, source: 'typed', start: 0 },
      { end: 12, source: 'dropped', start: 6 },
    ],
    text: 'hello garden',
  });
});

test('it labels one insertText of several words as typed, as the clipboard chip sends it', () => {
  expect(
    buildSpanStateFromEvents([
      { event: 'beforeinput', inputType: 'insertText', selection: [0, 0] },
      { event: 'input', value: 'chip test words' },
    ]),
  ).toStrictEqual({ spans: [{ end: 15, source: 'typed', start: 0 }], text: 'chip test words' });
});

test.each(['historyUndo', 'historyRedo'])(
  'it labels text that %s restores as typed',
  (inputType) => {
    expect(
      buildSpanState(
        { spans: [{ end: 12, source: 'typed', start: 0 }], text: 'hello  world' },
        buildPendingInput({ inputType, selectionEnd: 6, selectionStart: 6 }),
        'hello PASTED world',
      ),
    ).toStrictEqual({
      spans: [{ end: 18, source: 'typed', start: 0 }],
      text: 'hello PASTED world',
    });
  },
);

test('it makes the whole message one typed span when an edit has no input event before it', () => {
  expect(
    buildSpanState(
      {
        spans: [
          { end: 6, source: 'typed', start: 0 },
          { end: 12, source: 'pasted', start: 6 },
        ],
        text: 'hello PASTED',
      },
      undefined,
      'hello PASTED world',
    ),
  ).toStrictEqual({ spans: [{ end: 18, source: 'typed', start: 0 }], text: 'hello PASTED world' });
});

test('it makes the whole message one typed span when an edit lands away from the selection', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 11, source: 'typed', start: 0 }], text: 'hello world' },
      buildPendingInput({ inputType: 'insertFromPaste', selectionEnd: 0, selectionStart: 0 }),
      'hello world!!',
    ),
  ).toStrictEqual({ spans: [{ end: 13, source: 'typed', start: 0 }], text: 'hello world!!' });
});

test('it places a paste next to repeated text at the selection', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 4, source: 'typed', start: 0 }], text: 'abab' },
      buildPendingInput({ inputType: 'insertFromPaste', selectionEnd: 2, selectionStart: 2 }),
      'abababab',
    ),
  ).toStrictEqual({
    spans: [
      { end: 2, source: 'typed', start: 0 },
      { end: 6, source: 'pasted', start: 2 },
      { end: 8, source: 'typed', start: 6 },
    ],
    text: 'abababab',
  });
});

test('it labels the whole of a paste over a selection that shares letters with it', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 5, source: 'typed', start: 0 }], text: 'above' },
      buildPendingInput({ inputType: 'insertFromPaste', selectionEnd: 5, selectionStart: 0 }),
      'abort',
    ),
  ).toStrictEqual({ spans: [{ end: 5, source: 'pasted', start: 0 }], text: 'abort' });
});

test('it removes the typed character when a backspace sits between a typed and a pasted one', () => {
  expect(
    buildSpanState(
      {
        spans: [
          { end: 1, source: 'typed', start: 0 },
          { end: 2, source: 'pasted', start: 1 },
        ],
        text: 'aa',
      },
      buildPendingInput({
        inputType: 'deleteContentBackward',
        selectionEnd: 1,
        selectionStart: 1,
      }),
      'a',
    ),
  ).toStrictEqual({ spans: [{ end: 1, source: 'pasted', start: 0 }], text: 'a' });
});

test('it removes the pasted character when a forward delete sits between a typed and a pasted one', () => {
  expect(
    buildSpanState(
      {
        spans: [
          { end: 1, source: 'typed', start: 0 },
          { end: 2, source: 'pasted', start: 1 },
        ],
        text: 'aa',
      },
      buildPendingInput({
        inputType: 'deleteContentForward',
        selectionEnd: 1,
        selectionStart: 1,
      }),
      'a',
    ),
  ).toStrictEqual({ spans: [{ end: 1, source: 'typed', start: 0 }], text: 'a' });
});

test('it counts offsets in UTF-16 code units', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 3, source: 'typed', start: 0 }], text: '😀 ' },
      buildPendingInput({ inputType: 'insertFromPaste', selectionEnd: 3, selectionStart: 3 }),
      '😀 é😀',
    ),
  ).toStrictEqual({
    spans: [
      { end: 3, source: 'typed', start: 0 },
      { end: 6, source: 'pasted', start: 3 },
    ],
    text: '😀 é😀',
  });
});

test('it leaves no span once the text is empty', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 6, source: 'pasted', start: 0 }], text: 'PASTED' },
      buildPendingInput({
        inputType: 'deleteContentBackward',
        selectionEnd: 6,
        selectionStart: 0,
      }),
      '',
    ),
  ).toStrictEqual({ spans: [], text: '' });
});

test('it leaves no span for an empty message with no input event', () => {
  expect(
    buildSpanState({ spans: [{ end: 2, source: 'typed', start: 0 }], text: 'ab' }, undefined, ''),
  ).toStrictEqual({ spans: [], text: '' });
});
