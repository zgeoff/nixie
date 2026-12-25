import { expect, test } from 'bun:test';
import { pickNoteWriter } from './pick-note-writer.ts';

test.each([
  {
    title: 'nixie wrote and you left alone',
    versions: [
      { writer: 'nixie', body: { note: 'by day' } },
      { writer: 'you', body: { note: 'by day' } },
    ],
    writer: 'nixie',
  },
  {
    title: 'you wrote and nixie left alone',
    versions: [
      { writer: 'you', body: { note: 'by day' } },
      { writer: 'nixie', body: { note: 'by day' } },
    ],
    writer: 'you',
  },
  {
    title: 'nixie wrote and you changed',
    versions: [
      { writer: 'nixie', body: { note: 'by day' } },
      { writer: 'you', body: { note: 'by night' } },
    ],
    writer: 'you',
  },
  {
    title: 'you wrote and nixie changed',
    versions: [
      { writer: 'you', body: { note: 'by day' } },
      { writer: 'nixie', body: { note: 'by night' } },
    ],
    writer: 'nixie',
  },
  {
    title: "you added to a rule of nixie's that had none",
    versions: [
      { writer: 'nixie', body: {} },
      { writer: 'you', body: { note: 'by day' } },
    ],
    writer: 'you',
  },
  {
    title: 'nixie wrote and you put back after a change',
    versions: [
      { writer: 'nixie', body: { note: 'by day' } },
      { writer: 'you', body: { note: 'by night' } },
      { writer: 'you', body: { note: 'by day' } },
    ],
    writer: 'nixie',
  },
  {
    title: 'you wrote and put back after a change',
    versions: [
      { writer: 'you', body: { note: 'by day' } },
      { writer: 'nixie', body: { note: 'by night' } },
      { writer: 'you', body: { note: 'by day' } },
    ],
    writer: 'you',
  },
  {
    title: 'you wrote, nixie left alone and you put back after a change',
    versions: [
      { writer: 'you', body: { note: 'by day' } },
      { writer: 'nixie', body: { note: 'by day' } },
      { writer: 'you', body: { note: 'by night' } },
      { writer: 'you', body: { note: 'by day' } },
    ],
    writer: 'you',
  },
  {
    title: 'you wrote, nixie wrote again after a change and you put back',
    versions: [
      { writer: 'you', body: { note: 'by day' } },
      { writer: 'nixie', body: { note: 'by night' } },
      { writer: 'nixie', body: { note: 'by day' } },
      { writer: 'you', body: { note: 'at dawn' } },
      { writer: 'you', body: { note: 'by day' } },
    ],
    writer: 'nixie',
  },
  {
    title: "you wrote, and nixie may have written again in a version that can't be read",
    versions: [
      { writer: 'you', body: { note: 'by day' } },
      { writer: 'nixie', body: { note: 'by night' } },
      { writer: 'nixie', body: null },
      { writer: 'you', body: { note: 'by day' } },
    ],
    writer: 'nixie',
  },
  {
    title: "you wrote before a version of nixie's that can't be read",
    versions: [
      { writer: 'you', body: { note: 'by day' } },
      { writer: 'nixie', body: null },
      { writer: 'you', body: { note: 'by day' } },
    ],
    writer: 'you',
  },
  {
    title: "may come from a version of nixie's that can't be read",
    versions: [
      { writer: 'nixie', body: null },
      { writer: 'you', body: { note: 'by day' } },
    ],
    writer: 'nixie',
  },
  {
    title: "you wrote over a version of yours that can't be read",
    versions: [
      { writer: 'you', body: null },
      { writer: 'you', body: { note: 'by day' } },
    ],
    writer: 'you',
  },
] as const)('it gives $writer for a note that $title', (row) => {
  expect(pickNoteWriter(row.versions)).toBe(row.writer);
});
