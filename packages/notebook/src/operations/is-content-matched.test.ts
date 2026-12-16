import { expect, test } from 'bun:test';
import type { FindNotesInput, NoteContent } from '../types.ts';
import { isContentMatched } from './is-content-matched.ts';

test.each<{ name: string; query: FindNotesInput; content: NoteContent | null; isMatched: boolean }>(
  [
    {
      name: 'a plain list of a note',
      query: {},
      content: {
        title: 'Bread recipe',
        body: 'Rye and spelt.',
        tags: ['kitchen'],
        isPrivate: false,
      },
      isMatched: true,
    },
    { name: 'a plain list of a forgotten note', query: {}, content: null, isMatched: true },
    { name: 'text in a forgotten note', query: { text: 'rye' }, content: null, isMatched: false },
    {
      name: 'a tag on a forgotten note',
      query: { tag: 'kitchen' },
      content: null,
      isMatched: false,
    },
    {
      name: 'text in the body, in another case',
      query: { text: 'SPELT' },
      content: {
        title: 'Bread recipe',
        body: 'Rye and spelt.',
        tags: ['kitchen'],
        isPrivate: false,
      },
      isMatched: true,
    },
    {
      name: 'text in the title',
      query: { text: 'bread' },
      content: {
        title: 'Bread recipe',
        body: 'Rye and spelt.',
        tags: ['kitchen'],
        isPrivate: false,
      },
      isMatched: true,
    },
    {
      name: 'text in a tag',
      query: { text: 'kitch' },
      content: {
        title: 'Bread recipe',
        body: 'Rye and spelt.',
        tags: ['kitchen'],
        isPrivate: false,
      },
      isMatched: true,
    },
    {
      name: 'text found nowhere',
      query: { text: 'barley' },
      content: {
        title: 'Bread recipe',
        body: 'Rye and spelt.',
        tags: ['kitchen'],
        isPrivate: false,
      },
      isMatched: false,
    },
    {
      name: 'a tag the note has',
      query: { tag: 'kitchen' },
      content: {
        title: 'Bread recipe',
        body: 'Rye and spelt.',
        tags: ['kitchen'],
        isPrivate: false,
      },
      isMatched: true,
    },
    {
      name: 'a tag the note has in another case',
      query: { tag: 'kitchen' },
      content: { title: 'Bread recipe', body: '', tags: ['Kitchen'], isPrivate: false },
      isMatched: true,
    },
    {
      name: 'part of a tag the note has',
      query: { tag: 'kitch' },
      content: {
        title: 'Bread recipe',
        body: 'Rye and spelt.',
        tags: ['kitchen'],
        isPrivate: false,
      },
      isMatched: false,
    },
    {
      name: 'text and a tag, where only the tag matches',
      query: { tag: 'kitchen', text: 'x' },
      content: {
        title: 'Bread recipe',
        body: 'Rye and spelt.',
        tags: ['kitchen'],
        isPrivate: false,
      },
      isMatched: false,
    },
  ],
)('it decides $name', (row) => {
  expect(isContentMatched(row.query, row.content)).toBe(row.isMatched);
});
