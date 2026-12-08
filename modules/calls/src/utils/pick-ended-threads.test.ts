import { expect, test } from 'bun:test';
import { pickEndedThreads } from './pick-ended-threads';

test.each([
  {
    name: 'wakes the conversation at the end of a call the user started',
    call: { state: 'live', startedBy: 'you' },
    ringingThread: null,
    isRingerTold: false,
    threads: [{ thread: 'conversation', wake: true }],
  },
  {
    name: 'wakes the conversation at the end of its ring that nobody answered',
    call: { state: 'ringing', startedBy: 'nixie' },
    ringingThread: 'conversation',
    isRingerTold: false,
    threads: [{ thread: 'conversation', wake: true }],
  },
  {
    name: 'wakes nothing at the end of a ring the conversation made that was answered',
    call: { state: 'live', startedBy: 'nixie' },
    ringingThread: 'conversation',
    isRingerTold: false,
    threads: [{ thread: 'conversation', wake: false }],
  },
  {
    name: 'wakes only the task at the end of its ring that nobody answered',
    call: { state: 'ringing', startedBy: 'nixie' },
    ringingThread: 'task-garden',
    isRingerTold: false,
    threads: [
      { thread: 'conversation', wake: false },
      { thread: 'task-garden', wake: true },
    ],
  },
  {
    name: 'wakes nothing at the end of a ring a task made that was answered',
    call: { state: 'connecting', startedBy: 'nixie' },
    ringingThread: 'task-garden',
    isRingerTold: false,
    threads: [
      { thread: 'conversation', wake: false },
      { thread: 'task-garden', wake: false },
    ],
  },
  {
    name: 'wakes nothing at the end of a ring whose own result told the task it ended',
    call: { state: 'ringing', startedBy: 'nixie' },
    ringingThread: 'task-garden',
    isRingerTold: true,
    threads: [
      { thread: 'conversation', wake: false },
      { thread: 'task-garden', wake: false },
    ],
  },
] as const)('#pickEndedThreads $name', (row) => {
  expect(pickEndedThreads(row.call, row.ringingThread, row.isRingerTold)).toStrictEqual(
    row.threads,
  );
});
