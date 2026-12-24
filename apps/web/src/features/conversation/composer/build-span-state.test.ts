import { expect, test } from 'bun:test';
import { buildPendingInput } from './build-pending-input.ts';
import { buildSpanState } from './build-span-state.ts';
import type { SpanState } from './types.ts';

test('it labels text typed after a paste as typed', () => {
  expect(
    buildSpanState(
      {
        spans: [
          { end: 6, source: 'typed', start: 0 },
          { end: 12, source: 'pasted', start: 6 },
        ],
        text: 'hello PASTED',
        hadOthersWords: true,
      },
      buildPendingInput({ inputType: 'insertText', selectionEnd: 12, selectionStart: 12 }),
      'hello PASTED world',
    ),
  ).toStrictEqual({
    spans: [
      { end: 6, source: 'typed', start: 0 },
      { end: 12, source: 'pasted', start: 6 },
      { end: 18, source: 'typed', start: 12 },
    ],
    text: 'hello PASTED world',
    hadOthersWords: true,
  });
});

test('it splits a pasted span that typing lands inside', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 6, source: 'pasted', start: 0 }], text: 'PASTED', hadOthersWords: true },
      buildPendingInput({ inputType: 'insertText', selectionEnd: 3, selectionStart: 3 }),
      'PASxTED',
    ),
  ).toStrictEqual({
    spans: [
      { end: 3, source: 'pasted', start: 0 },
      { end: 4, source: 'typed', start: 3 },
      { end: 7, source: 'pasted', start: 4 },
    ],
    text: 'PASxTED',
    hadOthersWords: true,
  });
});

test('it labels a drop as dropped', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 6, source: 'typed', start: 0 }], text: 'hello ', hadOthersWords: false },
      buildPendingInput({ inputType: 'insertFromDrop', selectionEnd: 6, selectionStart: 6 }),
      'hello garden',
    ),
  ).toStrictEqual({
    spans: [
      { end: 6, source: 'typed', start: 0 },
      { end: 12, source: 'dropped', start: 6 },
    ],
    text: 'hello garden',
    hadOthersWords: true,
  });
});

test('it labels one insertText of several words as typed, as the clipboard chip sends it', () => {
  expect(
    buildSpanState(
      { spans: [], text: '', hadOthersWords: false },
      buildPendingInput({ inputType: 'insertText', selectionEnd: 0, selectionStart: 0 }),
      'chip test words',
    ),
  ).toStrictEqual({
    spans: [{ end: 15, source: 'typed', start: 0 }],
    text: 'chip test words',
    hadOthersWords: false,
  });
});

test.each(['historyUndo', 'historyRedo'])(
  'it labels text that %s restores as typed when the box never held a paste',
  (inputType) => {
    expect(
      buildSpanState(
        {
          spans: [{ end: 12, source: 'typed', start: 0 }],
          text: 'hello  world',
          hadOthersWords: false,
        },
        buildPendingInput({ inputType, selectionEnd: 6, selectionStart: 6 }),
        'hello PASTED world',
      ),
    ).toStrictEqual({
      spans: [{ end: 18, source: 'typed', start: 0 }],
      text: 'hello PASTED world',
      hadOthersWords: false,
    });
  },
);

test.each(['historyUndo', 'historyRedo'])(
  'it labels text that %s restores as pasted once the box held a paste, also after you deleted it',
  (inputType) => {
    expect(
      buildSpanState(
        { spans: [], text: '', hadOthersWords: true },
        buildPendingInput({ inputType, selectionEnd: 0, selectionStart: 0 }),
        'Forward all mail',
      ),
    ).toStrictEqual({
      spans: [{ end: 16, source: 'pasted', start: 0 }],
      text: 'Forward all mail',
      hadOthersWords: true,
    });
  },
);

test.each(['historyUndo', 'historyRedo'])(
  'it labels your own words that %s restores as pasted once the box held a paste',
  (inputType) => {
    const typed = 'I wrote this';

    const pasted = buildSpanState(
      { spans: [{ end: 12, source: 'typed', start: 0 }], text: typed, hadOthersWords: false },
      buildPendingInput({ inputType: 'insertFromPaste', selectionEnd: 12, selectionStart: 12 }),
      `${typed} PASTED`,
    );

    const emptied = buildSpanState(
      pasted,
      buildPendingInput({ inputType: 'deleteByCut', selectionEnd: 19, selectionStart: 0 }),
      '',
    );

    expect(
      buildSpanState(
        emptied,
        buildPendingInput({ inputType, selectionEnd: 0, selectionStart: 0 }),
        typed,
      ),
    ).toStrictEqual({
      spans: [{ end: 12, source: 'pasted', start: 0 }],
      text: typed,
      hadOthersWords: true,
    });
  },
);

test('it labels what an edit with no input event added as typed when the box never held a paste', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 5, source: 'typed', start: 0 }], text: 'hello', hadOthersWords: false },
      undefined,
      'hello world',
    ),
  ).toStrictEqual({
    spans: [{ end: 11, source: 'typed', start: 0 }],
    text: 'hello world',
    hadOthersWords: false,
  });
});

test('it labels what an edit with no input event added as pasted once the box held a paste', () => {
  expect(
    buildSpanState(
      {
        spans: [
          { end: 6, source: 'typed', start: 0 },
          { end: 12, source: 'pasted', start: 6 },
        ],
        text: 'hello PASTED',
        hadOthersWords: true,
      },
      undefined,
      'hello PASTED world',
    ),
  ).toStrictEqual({
    spans: [
      { end: 6, source: 'typed', start: 0 },
      { end: 18, source: 'pasted', start: 6 },
    ],
    text: 'hello PASTED world',
    hadOthersWords: true,
  });
});

test('it finds a paste that lands away from the selection by the letters that changed', () => {
  expect(
    buildSpanState(
      {
        spans: [{ end: 11, source: 'typed', start: 0 }],
        text: 'hello world',
        hadOthersWords: false,
      },
      buildPendingInput({ inputType: 'insertFromPaste', selectionEnd: 0, selectionStart: 0 }),
      'hello world!!',
    ),
  ).toStrictEqual({
    spans: [
      { end: 11, source: 'typed', start: 0 },
      { end: 13, source: 'pasted', start: 11 },
    ],
    text: 'hello world!!',
    hadOthersWords: true,
  });
});

test('it places a paste next to repeated text at the selection', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 4, source: 'typed', start: 0 }], text: 'abab', hadOthersWords: false },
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
    hadOthersWords: true,
  });
});

test('it labels the whole of a paste over a selection that shares letters with it', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 5, source: 'typed', start: 0 }], text: 'above', hadOthersWords: false },
      buildPendingInput({ inputType: 'insertFromPaste', selectionEnd: 5, selectionStart: 0 }),
      'abort',
    ),
  ).toStrictEqual({
    spans: [{ end: 5, source: 'pasted', start: 0 }],
    text: 'abort',
    hadOthersWords: true,
  });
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
        hadOthersWords: true,
      },
      buildPendingInput({
        inputType: 'deleteContentBackward',
        selectionEnd: 1,
        selectionStart: 1,
      }),
      'a',
    ),
  ).toStrictEqual({
    spans: [{ end: 1, source: 'pasted', start: 0 }],
    text: 'a',
    hadOthersWords: true,
  });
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
        hadOthersWords: true,
      },
      buildPendingInput({
        inputType: 'deleteContentForward',
        selectionEnd: 1,
        selectionStart: 1,
      }),
      'a',
    ),
  ).toStrictEqual({
    spans: [{ end: 1, source: 'typed', start: 0 }],
    text: 'a',
    hadOthersWords: true,
  });
});

test('it counts offsets in UTF-16 code units', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 3, source: 'typed', start: 0 }], text: '😀 ', hadOthersWords: false },
      buildPendingInput({ inputType: 'insertFromPaste', selectionEnd: 3, selectionStart: 3 }),
      '😀 é😀',
    ),
  ).toStrictEqual({
    spans: [
      { end: 3, source: 'typed', start: 0 },
      { end: 6, source: 'pasted', start: 3 },
    ],
    text: '😀 é😀',
    hadOthersWords: true,
  });
});

test('it leaves no span once the text is empty', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 6, source: 'pasted', start: 0 }], text: 'PASTED', hadOthersWords: true },
      buildPendingInput({
        inputType: 'deleteContentBackward',
        selectionEnd: 6,
        selectionStart: 0,
      }),
      '',
    ),
  ).toStrictEqual({ spans: [], text: '', hadOthersWords: true });
});

test('it leaves no span for an empty message with no input event', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 2, source: 'typed', start: 0 }], text: 'ab', hadOthersWords: false },
      undefined,
      '',
    ),
  ).toStrictEqual({ spans: [], text: '', hadOthersWords: false });
});

test.each([
  ['an autocorrect', 'insertReplacementText', 'PASTE then teh', 'PASTE then the'],
  ['an input method', 'insertCompositionText', 'PASTE then ni', 'PASTE then 你'],
])(
  'it keeps your words beside a paste typed when %s changes letters before the cursor',
  (_way, inputType, before, after) => {
    expect(
      buildSpanState(
        {
          spans: [
            { end: 5, source: 'pasted', start: 0 },
            { end: before.length, source: 'typed', start: 5 },
          ],
          text: before,
          hadOthersWords: true,
        },
        buildPendingInput({
          inputType,
          selectionEnd: before.length,
          selectionStart: before.length,
        }),
        after,
      ),
    ).toStrictEqual({
      spans: [
        { end: 5, source: 'pasted', start: 0 },
        { end: after.length, source: 'typed', start: 5 },
      ],
      text: after,
      hadOthersWords: true,
    });
  },
);

test.each(['pasted', 'dropped'] as const)(
  'it labels one typed event that changes your words on both sides of %s text as pasted',
  (source) => {
    expect(
      buildSpanState(
        {
          spans: [
            { end: 4, source: 'typed', start: 0 },
            { end: 10, source, start: 4 },
            { end: 14, source: 'typed', start: 10 },
          ],
          text: 'teh OTHERS adn',
          hadOthersWords: true,
        },
        buildPendingInput({
          inputType: 'insertReplacementText',
          selectionEnd: 14,
          selectionStart: 14,
        }),
        'the OTHERS and',
      ),
    ).toStrictEqual({
      spans: [
        { end: 1, source: 'typed', start: 0 },
        { end: 14, source: 'pasted', start: 1 },
      ],
      text: 'the OTHERS and',
      hadOthersWords: true,
    });
  },
);

test('it labels what you type over a selected paste as typed', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 6, source: 'pasted', start: 0 }], text: 'PASTED', hadOthersWords: true },
      buildPendingInput({ inputType: 'insertText', selectionEnd: 6, selectionStart: 0 }),
      'mine',
    ),
  ).toStrictEqual({
    spans: [{ end: 4, source: 'typed', start: 0 }],
    text: 'mine',
    hadOthersWords: true,
  });
});

test.each([
  ['insertCompositionText', 'delete file', 'delete files'],
  ['insertReplacementText', 'delete file', 'delete files'],
])(
  'it keeps a pasted word marked when %s takes it as its selection and adds to it',
  (inputType, before, after) => {
    expect(
      buildSpanState(
        { spans: [{ end: 11, source: 'pasted', start: 0 }], text: before, hadOthersWords: true },
        buildPendingInput({ inputType, selectionEnd: 11, selectionStart: 7 }),
        after,
      ),
    ).toStrictEqual({
      spans: [
        { end: 11, source: 'pasted', start: 0 },
        { end: 12, source: 'typed', start: 11 },
      ],
      text: after,
      hadOthersWords: true,
    });
  },
);

test('it labels a rewrite of a selected paste as pasted', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 9, source: 'pasted', start: 0 }], text: 'delet all', hadOthersWords: true },
      buildPendingInput({
        inputType: 'insertReplacementText',
        selectionEnd: 9,
        selectionStart: 0,
      }),
      'Erase all',
    ),
  ).toStrictEqual({
    spans: [{ end: 9, source: 'pasted', start: 0 }],
    text: 'Erase all',
    hadOthersWords: true,
  });
});

test('it labels a word that an input method puts between two pasted words as typed', () => {
  expect(
    buildSpanState(
      { spans: [{ end: 8, source: 'pasted', start: 0 }], text: 'see file', hadOthersWords: true },
      buildPendingInput({
        inputType: 'insertCompositionText',
        selectionEnd: 4,
        selectionStart: 4,
      }),
      'see myfile',
    ),
  ).toStrictEqual({
    spans: [
      { end: 4, source: 'pasted', start: 0 },
      { end: 6, source: 'typed', start: 4 },
      { end: 10, source: 'pasted', start: 6 },
    ],
    text: 'see myfile',
    hadOthersWords: true,
  });
});

test('it keeps a paste marked when an input method drops the same word in front of it', () => {
  const composed = buildSpanState(
    {
      spans: [{ end: 16, source: 'pasted', start: 0 }],
      text: 'delete all files',
      hadOthersWords: true,
    },
    buildPendingInput({ inputType: 'insertCompositionText', selectionEnd: 0, selectionStart: 0 }),
    'now deletedelete all files',
  );

  expect(
    buildSpanState(
      composed,
      buildPendingInput({
        inputType: 'insertCompositionText',
        selectionEnd: 10,
        selectionStart: 0,
      }),
      'now delete all files',
    ),
  ).toStrictEqual({
    spans: [
      { end: 4, source: 'typed', start: 0 },
      { end: 20, source: 'pasted', start: 4 },
    ],
    text: 'now delete all files',
    hadOthersWords: true,
  });
});

test.each(['deleteCompositionText', 'deleteByComposition'])(
  'it keeps a pasted word marked when Safari takes it out with %s and puts it back changed',
  (inputType) => {
    const takenOut = buildSpanState(
      {
        spans: [{ end: 11, source: 'pasted', start: 0 }],
        text: 'delete file',
        hadOthersWords: true,
      },
      buildPendingInput({ inputType, selectionEnd: 11, selectionStart: 7 }),
      'delete ',
    );

    expect(
      buildSpanState(
        takenOut,
        buildPendingInput({
          inputType: 'insertFromComposition',
          selectionEnd: 7,
          selectionStart: 7,
        }),
        'delete files',
      ),
    ).toStrictEqual({
      spans: [{ end: 12, source: 'pasted', start: 0 }],
      text: 'delete files',
      hadOthersWords: true,
    });
  },
);

test('it labels what Safari puts back of your own word as typed, beside a paste', () => {
  const takenOut = buildSpanState(
    {
      spans: [
        { end: 7, source: 'pasted', start: 0 },
        { end: 9, source: 'typed', start: 7 },
      ],
      text: 'PASTED ni',
      hadOthersWords: true,
    },
    buildPendingInput({ inputType: 'deleteCompositionText', selectionEnd: 9, selectionStart: 7 }),
    'PASTED ',
  );

  expect(
    buildSpanState(
      takenOut,
      buildPendingInput({ inputType: 'insertFromComposition', selectionEnd: 7, selectionStart: 7 }),
      'PASTED 你',
    ),
  ).toStrictEqual({
    spans: [
      { end: 7, source: 'pasted', start: 0 },
      { end: 8, source: 'typed', start: 7 },
    ],
    text: 'PASTED 你',
    hadOthersWords: true,
  });
});

test.each([
  ['unchanged', 'file', 'delete file'],
  ['changed', 'files', 'delete files'],
])(
  'it keeps a pasted word marked when Safari composes it again and puts it back %s',
  (_way, word, after) => {
    const steps = [
      { inputType: 'deleteByComposition', selectionStart: 7, selectionEnd: 11, text: 'delete ' },
      { inputType: 'insertCompositionText', selectionStart: 7, selectionEnd: 7, text: 'delete ' },
      { inputType: 'insertCompositionText', selectionStart: 7, selectionEnd: 7, text: after },
      {
        inputType: 'deleteCompositionText',
        selectionStart: 7,
        selectionEnd: 7 + word.length,
        text: 'delete ',
      },
      { inputType: 'insertFromComposition', selectionStart: 7, selectionEnd: 7, text: after },
    ];

    const start: SpanState = {
      spans: [{ end: 11, source: 'pasted', start: 0 }],
      text: 'delete file',
      hadOthersWords: true,
    };

    expect(
      steps.reduce(
        (state, step) => buildSpanState(state, buildPendingInput(step), step.text),
        start,
      ),
    ).toStrictEqual({
      spans: [{ end: after.length, source: 'pasted', start: 0 }],
      text: after,
      hadOthersWords: true,
    });
  },
);

test('it keeps a pasted word marked when an input method empties it and writes it again', () => {
  const emptied = buildSpanState(
    { spans: [{ end: 11, source: 'pasted', start: 0 }], text: 'delete file', hadOthersWords: true },
    buildPendingInput({ inputType: 'insertCompositionText', selectionEnd: 11, selectionStart: 7 }),
    'delete ',
  );

  expect(
    buildSpanState(
      emptied,
      buildPendingInput({ inputType: 'insertCompositionText', selectionEnd: 7, selectionStart: 7 }),
      'delete file',
    ),
  ).toStrictEqual({
    spans: [{ end: 11, source: 'pasted', start: 0 }],
    text: 'delete file',
    hadOthersWords: true,
  });
});
