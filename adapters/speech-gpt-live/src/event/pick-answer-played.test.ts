import { expect, test } from 'bun:test';
import { pickAnswerPlayed } from './pick-answer-played';

test.each([
  {
    name: 'an answer spoken to its end',
    sentText: 'You have a dentist at nine.',
    spoken: ['You have a dentist', ' at nine.'],
    firstSpokenAtMs: 1_000_900,
    isCutting: false,
    expected: { firstAudioMs: 900, isCutOffByLayer: false, isInterruptedByYou: false },
  },
  {
    name: 'an answer paraphrased to its end',
    sentText: 'You have a dentist at nine.',
    spoken: ["You've got the dentist at nine."],
    firstSpokenAtMs: 1_001_200,
    isCutting: false,
    expected: { firstAudioMs: 1200, isCutOffByLayer: false, isInterruptedByYou: false },
  },
  {
    name: 'an answer paraphrased in another order',
    sentText: 'You have a dentist at nine and a call at eleven.',
    spoken: ["At eleven there's a call,", ' and the dentist is at nine.'],
    firstSpokenAtMs: 1_000_800,
    isCutting: false,
    expected: { firstAudioMs: 800, isCutOffByLayer: false, isInterruptedByYou: false },
  },
  {
    name: 'an answer the layer stopped short',
    sentText: 'You have a dentist at nine.',
    spoken: ['You have a dentist'],
    firstSpokenAtMs: 1_000_700,
    isCutting: false,
    expected: { firstAudioMs: 700, isCutOffByLayer: true, isInterruptedByYou: false },
  },
  {
    name: 'an answer of which the layer spoke only the last sentence',
    sentText: 'You have a dentist at nine. Your sister called about Sunday lunch.',
    spoken: ['Your sister called about Sunday lunch.'],
    firstSpokenAtMs: 1_000_700,
    isCutting: false,
    expected: { firstAudioMs: 700, isCutOffByLayer: true, isInterruptedByYou: false },
  },
  {
    name: 'an answer the user talked over',
    sentText: 'You have a dentist at nine.',
    spoken: ['You have a dentist'],
    firstSpokenAtMs: 1_000_700,
    isCutting: true,
    expected: { firstAudioMs: 700, isCutOffByLayer: false, isInterruptedByYou: true },
  },
  {
    name: 'an answer of which no words arrived',
    sentText: 'You have a dentist at nine.',
    spoken: [],
    firstSpokenAtMs: null,
    isCutting: false,
    expected: { firstAudioMs: null, isCutOffByLayer: true, isInterruptedByYou: false },
  },
])('it reports $name', (row) => {
  const line = {
    sentText: row.sentText,
    spoken: row.spoken.map((text, index) => ({
      text,
      startMs: index * 1000,
      endMs: index * 1000 + 900,
    })),
    sentAtMs: 1_000_000,
    firstSpokenAtMs: row.firstSpokenAtMs,
    isCutting: row.isCutting,
  };

  expect(pickAnswerPlayed(line, 'item_a1')).toStrictEqual({
    kind: 'answer_played',
    handOffID: 'item_a1',
    ...row.expected,
  });
});
