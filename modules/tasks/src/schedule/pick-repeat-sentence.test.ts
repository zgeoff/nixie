import { expect, test } from 'bun:test';
import { pickRepeatSentence } from './pick-repeat-sentence.ts';

test('it says nothing to a call that asks for the job as it is', () => {
  expect(
    pickRepeatSentence(
      {
        trigger: { at: '2026-12-21T09:00:00.000Z' },
        tools: ['notes_list', 'web_search'],
        limits: { turns: 20, dollars: null },
        nextFireAtMs: Date.parse('2026-12-21T09:00:00.000Z'),
      },
      {
        trigger: { at: '2026-12-21T20:00:00+11:00' },
        isStartGiven: false,
        tools: ['web_search', 'notes_list'],
        limits: { turns: 20, dollars: null },
      },
    ),
  ).toBeNull();
});

test('it says nothing to a call that repeats a schedule and leaves its start date to the day of the call', () => {
  expect(
    pickRepeatSentence(
      {
        trigger: {
          schedule: {
            repeat: { frequency: 'daily', at: ['09:00'], starts: '2026-12-20' },
            zone: 'UTC',
            catchUp: 'once',
          },
        },
        tools: ['notes_list'],
        limits: { turns: null, dollars: null },
        nextFireAtMs: Date.parse('2026-12-21T09:00:00.000Z'),
      },
      {
        trigger: {
          schedule: {
            catchUp: 'once',
            zone: 'UTC',
            repeat: { starts: '2026-12-22', at: ['09:00'], frequency: 'daily' },
          },
        },
        isStartGiven: false,
        tools: ['notes_list'],
        limits: { turns: null, dollars: null },
      },
    ),
  ).toBeNull();
});

test('it tells a call at a new time that the job keeps its time', () => {
  expect(
    pickRepeatSentence(
      {
        trigger: { at: '2026-12-21T09:00:00.000Z' },
        tools: ['notes_list'],
        limits: { turns: null, dollars: null },
        nextFireAtMs: Date.parse('2026-12-21T09:00:00.000Z'),
      },
      {
        trigger: { at: '2026-12-21T10:00:00.000Z' },
        isStartGiven: false,
        tools: ['notes_list'],
        limits: { turns: null, dollars: null },
      },
    ),
  ).toBe(
    'It is already scheduled for 2026-12-21T09:00:00.000Z. Unschedule it first to change the time.',
  );
});

test.each([
  {
    differs: 'the schedule',
    asked: {
      trigger: {
        schedule: { repeat: { frequency: 'weekly', byDay: ['mon'] }, zone: 'UTC', catchUp: 'once' },
      },
      tools: ['notes_list'],
      limits: { turns: null, dollars: null },
    },
    sentence:
      'It is already scheduled for 2026-12-21T09:00:00.000Z. Unschedule it first to change the schedule.',
  },
  {
    differs: 'the tools',
    asked: {
      trigger: { at: '2026-12-21T09:00:00.000Z' },
      tools: ['web_search'],
      limits: { turns: null, dollars: null },
    },
    sentence:
      'It is already scheduled for 2026-12-21T09:00:00.000Z. Unschedule it first to change the tools.',
  },
  {
    differs: 'the time, the tools and the limits',
    asked: {
      trigger: { at: '2026-12-22T09:00:00.000Z' },
      tools: ['web_search'],
      limits: { turns: null, dollars: 2 },
    },
    sentence:
      'It is already scheduled for 2026-12-21T09:00:00.000Z. Unschedule it first to change the time, the tools and the limits.',
  },
] as const)('it names $differs that a call would change', (row) => {
  expect(
    pickRepeatSentence(
      {
        trigger: { at: '2026-12-21T09:00:00.000Z' },
        tools: ['notes_list'],
        limits: { turns: null, dollars: null },
        nextFireAtMs: Date.parse('2026-12-21T09:00:00.000Z'),
      },
      { ...row.asked, isStartGiven: false },
    ),
  ).toBe(row.sentence);
});
