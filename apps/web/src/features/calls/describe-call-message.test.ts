import { expect, test } from 'bun:test';
import { describeCallMessage } from './describe-call-message.ts';

test.each([
  {
    title: 'a summary',
    text: 'Summary of the call cal_y8kk, 12 min long:\nYou settled on tulips.\nIt ended when Your human hung up. Every word is on the thread thr_1tir, which log_read opens.',
    words: 'Summary of the call, 12 min long:\nYou settled on tulips.\nYou hung up.',
  },
  {
    title: 'a summary of several lines, with news that came too late',
    text: 'Summary of the call cal_y8kk, 1 min long:\nTulips it is.\n\nStill open: the gate.\nIt ended because the connection dropped. Every word is on the thread thr_1tir, which log_read opens.\nCame too late for the call:\nThe bulbs were not ordered.',
    words:
      'Summary of the call, 1 min long:\nTulips it is.\n\nStill open: the gate.\nThe connection dropped.\nCame too late for the call:\nThe bulbs were not ordered.',
  },
  {
    title: 'a summary from before reports said how the call ended',
    text: 'Summary of the call call-1, 1 min long:\nYou settled on tulips.\nEvery word is on the thread calls/call-1, which log_read opens.',
    words: 'Summary of the call, 1 min long:\nYou settled on tulips.',
  },
  {
    title: 'a call with no summary',
    text: 'The call cal_y8kk ended with no summary. It ended when the agent on the call hung up. It was 3 min long. What it did: 2 garden.dig ended as done. 1 garden.rake ended as failed. Every word is on the thread thr_1tir, which log_read opens.',
    words:
      'The call ended with no summary. nixie ended the call. It was 3 min long. What it did: garden.dig (2 done), garden.rake (1 failed).',
  },
  {
    title: 'a call with no summary from before reports said how the call ended',
    text: 'The call call-1 ended with no summary. Every word is on the thread calls/call-1, which log_read opens.',
    words: 'The call ended with no summary.',
  },
  {
    title: 'a call that never connected',
    text: 'The call cal_y8kk never connected. It ended when J. Moss hung up.',
    words: 'The call never connected. You hung up.',
  },
  {
    title: 'a ring that you declined',
    text: 'The call cal_ymhu ended because Your human declined.',
    words: 'The call was declined.',
  },
  {
    title: 'a ring that you did not answer',
    text: 'The call cal_ymhu ended because Your human did not answer.',
    words: 'The call went unanswered.',
  },
  {
    title: 'a ring that the agent took back',
    text: 'The call cal_ymhu ended when you hung up.',
    words: 'nixie ended the call.',
  },
  {
    title: 'a ring that you answered',
    text: 'Your human answered the call cal_ymhu.',
    words: 'You answered the call.',
  },
  {
    title: 'a ring that reached no browser',
    text: 'The ring of the call cal_ymhu reached no browser, so Your human never saw it. Send a message instead.',
    words: 'nixie rang, but the call reached no browser.',
  },
])('it says $title in words for you', (row) => {
  expect(describeCallMessage(row.text)).toBe(row.words);
});

test.each(['The bulbs came.', 'The call cal_ymhu moved to the shed.'])(
  'it knows no words for %j',
  (text) => {
    expect(describeCallMessage(text)).toBeNull();
  },
);
