import { expect, test } from 'bun:test';
import { pickNoteWriter } from './pick-note-writer.ts';

test.each([
  {
    title: 'nixie wrote and you left alone',
    versions: [
      { actorID: 'assistant', body: { note: 'by day' } },
      { actorID: 'owner', body: { note: 'by day' } },
    ],
    writer: 'nixie',
  },
  {
    title: 'you wrote and nixie left alone',
    versions: [
      { actorID: 'owner', body: { note: 'by day' } },
      { actorID: 'assistant', body: { note: 'by day' } },
    ],
    writer: 'you',
  },
  {
    title: 'nixie wrote and you changed',
    versions: [
      { actorID: 'assistant', body: { note: 'by day' } },
      { actorID: 'owner', body: { note: 'by night' } },
    ],
    writer: 'you',
  },
  {
    title: 'you wrote and nixie changed',
    versions: [
      { actorID: 'owner', body: { note: 'by day' } },
      { actorID: 'assistant', body: { note: 'by night' } },
    ],
    writer: 'nixie',
  },
  {
    title: "you added to a rule of nixie's that had none",
    versions: [
      { actorID: 'assistant', body: {} },
      { actorID: 'owner', body: { note: 'by day' } },
    ],
    writer: 'you',
  },
  {
    title: 'nixie wrote and you put back after a change',
    versions: [
      { actorID: 'assistant', body: { note: 'by day' } },
      { actorID: 'owner', body: { note: 'by night' } },
      { actorID: 'owner', body: { note: 'by day' } },
    ],
    writer: 'nixie',
  },
  {
    title: 'you wrote and put back after a change',
    versions: [
      { actorID: 'owner', body: { note: 'by day' } },
      { actorID: 'assistant', body: { note: 'by night' } },
      { actorID: 'owner', body: { note: 'by day' } },
    ],
    writer: 'you',
  },
  {
    title: 'you wrote, nixie left alone and you put back after a change',
    versions: [
      { actorID: 'owner', body: { note: 'by day' } },
      { actorID: 'assistant', body: { note: 'by day' } },
      { actorID: 'owner', body: { note: 'by night' } },
      { actorID: 'owner', body: { note: 'by day' } },
    ],
    writer: 'you',
  },
  {
    title: 'you wrote, nixie wrote again after a change and you put back',
    versions: [
      { actorID: 'owner', body: { note: 'by day' } },
      { actorID: 'assistant', body: { note: 'by night' } },
      { actorID: 'assistant', body: { note: 'by day' } },
      { actorID: 'owner', body: { note: 'at dawn' } },
      { actorID: 'owner', body: { note: 'by day' } },
    ],
    writer: 'nixie',
  },
  {
    title: "you wrote, and nixie may have written again in a version that can't be read",
    versions: [
      { actorID: 'owner', body: { note: 'by day' } },
      { actorID: 'assistant', body: { note: 'by night' } },
      { actorID: 'assistant', body: null },
      { actorID: 'owner', body: { note: 'by day' } },
    ],
    writer: 'nixie',
  },
  {
    title: "you wrote before a version of nixie's that can't be read",
    versions: [
      { actorID: 'owner', body: { note: 'by day' } },
      { actorID: 'assistant', body: null },
      { actorID: 'owner', body: { note: 'by day' } },
    ],
    writer: 'you',
  },
  {
    title: "may come from a version of nixie's that can't be read",
    versions: [
      { actorID: 'assistant', body: null },
      { actorID: 'owner', body: { note: 'by day' } },
    ],
    writer: 'nixie',
  },
  {
    title: "you wrote over a version of yours that can't be read",
    versions: [
      { actorID: 'owner', body: null },
      { actorID: 'owner', body: { note: 'by day' } },
    ],
    writer: 'you',
  },
] as const)('it gives $writer for a note that $title', (row) => {
  expect(pickNoteWriter(row.versions, 'owner')).toBe(row.writer);
});
