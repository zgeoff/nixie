import { expect, test } from 'bun:test';
import type { LiveEvent } from '../types.ts';
import { pickWorkingLine } from './pick-working-line.ts';

test.each<{ title: string; event: LiveEvent; line: string | null }>([
  {
    title: 'takes a new line of the thread',
    event: {
      kind: 'preview',
      preview: { kind: 'feature', name: 'workingline', threadID: 'bed', value: 'Counting pots…' },
    },
    line: 'Counting pots…',
  },
  {
    title: 'drops the line when nixie clears it',
    event: {
      kind: 'preview',
      preview: { kind: 'feature', name: 'workingline', threadID: 'bed', value: null },
    },
    line: null,
  },
  {
    title: "keeps the line on another thread's line",
    event: {
      kind: 'preview',
      preview: { kind: 'feature', name: 'workingline', threadID: 'path', value: 'Raking…' },
    },
    line: 'Sorting seeds…',
  },
  {
    title: "keeps the line on another feature's preview",
    event: {
      kind: 'preview',
      preview: { kind: 'feature', name: 'garden', threadID: 'bed', value: 'Raking…' },
    },
    line: 'Sorting seeds…',
  },
  {
    title: 'keeps the line as the turn writes',
    event: {
      kind: 'preview',
      preview: {
        kind: 'text-delta',
        threadID: 'bed',
        turnID: 'turn-1',
        messageID: 'msg-1',
        text: 'Peas',
      },
    },
    line: 'Sorting seeds…',
  },
  {
    title: 'drops the line when the turn ends',
    event: {
      kind: 'preview',
      preview: { kind: 'turn-ended', threadID: 'bed', turnID: 'turn-1', outcome: 'finished' },
    },
    line: null,
  },
  {
    title: 'drops the line when the stream opens again',
    event: { kind: 'opened', headSeq: 4, feedID: 'feed-1' },
    line: null,
  },
])('it $title', (row) => {
  expect(pickWorkingLine('Sorting seeds…', row.event, 'bed')).toBe(row.line);
});
