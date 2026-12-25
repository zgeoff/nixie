import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { formatActionContents } from './format-action-contents.ts';

type ReadAction = OutputOf<'kernel.result'>;

function setupTest() {
  return {
    formatInput: (input: ReadAction['input']) =>
      formatActionContents({ result: null, input }).input,
    formatResult: (result: ReadAction['result']) =>
      formatActionContents({ result, input: { kind: 'forgotten' } }).result,
  };
}

test('it keeps each text field of an input as text and puts the rest together as JSON', () => {
  const ctx = setupTest();

  const contents = ctx.formatInput({
    kind: 'present',
    value: {
      language: 'python',
      program: 'a = 1\nprint(a)',
      files: [{ path: 'in.csv' }],
      limit: 3,
    },
  });

  expect(contents).toStrictEqual({
    kind: 'parts',
    parts: [
      { label: 'language', text: 'python' },
      { label: 'program', text: 'a = 1\nprint(a)' },
      {
        label: 'Other values',
        text: '{\n  "files": [\n    {\n      "path": "in.csv"\n    }\n  ],\n  "limit": 3\n}',
      },
    ],
  });
});

test.each([
  { name: 'several lines', text: 'kale 4\nbeans 7\n' },
  { name: 'one line', text: 'kale 4' },
])('it shows $name of text inside a field alone, and the rest of that field in the JSON', (row) => {
  const ctx = setupTest();

  const contents = ctx.formatResult({
    kind: 'done',
    actionID: 'action-1',
    value: {
      stdout: { text: row.text, bytes: 15 },
      stderr: { text: '', bytes: 0 },
      about: { type: 'garden.bed', id: 'bed-3' },
    },
  });

  expect(contents).toStrictEqual({
    kind: 'parts',
    parts: [
      { label: 'stdout', text: row.text },
      {
        label: 'Other values',
        text: JSON.stringify(
          {
            stdout: { bytes: 15 },
            stderr: { text: '', bytes: 0 },
            about: { type: 'garden.bed', id: 'bed-3' },
          },
          null,
          2,
        ),
      },
    ],
  });
});

test.each([
  { kind: 'forgotten', text: 'This was forgotten.' },
  { kind: 'damaged', text: 'This record is damaged.' },
] as const)('it says why a $kind input is not shown', (row) => {
  const ctx = setupTest();

  expect(ctx.formatInput({ kind: row.kind })).toStrictEqual({ kind: 'sentence', text: row.text });
});

test.each([
  { name: 'no value', value: null, text: 'none' },
  { name: 'a text', value: 'two\nlines', text: 'two\nlines' },
  { name: 'a list', value: [1], text: '[\n  1\n]' },
  { name: 'an empty object', value: {}, text: '{}' },
])('it shows a result of $name whole', (row) => {
  const ctx = setupTest();
  const contents = ctx.formatResult({ kind: 'done', actionID: 'action-1', value: row.value });

  expect(contents).toStrictEqual({ kind: 'parts', parts: [{ label: null, text: row.text }] });
});

test('it says that you rejected an action', () => {
  const ctx = setupTest();

  const contents = ctx.formatResult({
    kind: 'rejected',
    actionID: 'action-1',
    byActorID: 'actor-1',
  });

  expect(contents).toStrictEqual({ kind: 'sentence', text: 'You rejected it, so nothing ran.' });
});

test('it gives the reason a result is missing in the words of the result', () => {
  const ctx = setupTest();

  const contents = ctx.formatResult({
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the result of this action expired',
  });

  expect(contents).toStrictEqual({ kind: 'sentence', text: 'The result of this action expired.' });
});

test('it says that an action with no result yet has not finished', () => {
  const ctx = setupTest();

  expect(ctx.formatResult(null)).toStrictEqual({
    kind: 'sentence',
    text: 'This has not finished.',
  });
});

test('it leaves out the arguments that a waiting question holds', () => {
  const ctx = setupTest();

  const contents = ctx.formatResult({
    kind: 'asked',
    actionID: 'action-1',
    questionID: 'question-1',
    shortID: 'q1',
    reason: { text: 'ruled', credits: [], detail: { always: { args: { to: 'the shed' } } } },
  });

  expect(contents).toStrictEqual({
    kind: 'sentence',
    text: 'It waits for your approval. Answer it in Approvals.',
  });
});

test.each([
  {
    ended: 'an answer that failed',
    result: { kind: 'failed', actionID: 'action-1', reason: 'no room for beans' },
  },
  {
    ended: 'an action that nixie refused',
    result: { kind: 'refused', actionID: 'action-1', refusal: {}, sentence: 'No room for beans.' },
  },
  {
    ended: 'an answer that ran nothing',
    result: {
      kind: 'done',
      actionID: 'action-1',
      value: {
        kind: 'not-run',
        result: { kind: 'failed', actionID: 'action-2', reason: 'no room for beans' },
      },
    },
  },
  {
    ended: 'a send that failed',
    result: {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'failed', reason: 'no room for beans' },
    },
  },
] as const)('it gives the reason of $ended', (row) => {
  const ctx = setupTest();

  expect(JSON.stringify(ctx.formatResult(row.result))).toMatch(/no room for beans/iu);
});
