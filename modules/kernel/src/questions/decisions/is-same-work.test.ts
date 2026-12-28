import { expect, test } from 'bun:test';
import { isSameWork } from './is-same-work.ts';

test.each([
  {
    name: 'the same assignment',
    asked: [
      { type: 'garden.helper', id: 'iris' },
      { type: 'garden.round', id: 'friday' },
    ],
    asker: [
      { type: 'garden.helper', id: 'iris' },
      { type: 'garden.round', id: 'friday' },
    ],
    isAdded: true,
    same: true,
  },
  {
    name: 'a chat with the lifetime and the grant of a scheduled round',
    asked: [
      { type: 'garden.helper', id: 'iris' },
      { type: 'garden.grant', id: 'beds' },
      { type: 'garden.round', id: 'friday' },
    ],
    asker: [
      { type: 'garden.helper', id: 'iris' },
      { type: 'garden.grant', id: 'beds' },
      { type: 'garden.round', id: 'chat' },
    ],
    isAdded: true,
    same: false,
  },
  {
    name: 'an added actor that names no assignment',
    asked: [
      { type: 'garden.helper', id: 'iris' },
      { type: 'garden.grant', id: 'beds' },
    ],
    asker: [
      { type: 'garden.helper', id: 'iris' },
      { type: 'garden.grant', id: 'beds' },
    ],
    isAdded: true,
    same: false,
  },
  {
    name: 'work that holds one assignment more than the asking work',
    asked: [
      { type: 'garden.round', id: 'friday' },
      { type: 'garden.round', id: 'chat' },
    ],
    asker: [{ type: 'garden.round', id: 'friday' }],
    isAdded: false,
    same: false,
  },
  {
    name: 'a question from before assignments, asked about by work that now names one',
    asked: [{ type: 'garden.season', id: 'spring' }],
    asker: [
      { type: 'garden.season', id: 'spring' },
      { type: 'garden.round', id: 'chat' },
    ],
    isAdded: false,
    same: true,
  },
  {
    name: 'an assignment asked about by work that names none',
    asked: [
      { type: 'garden.season', id: 'spring' },
      { type: 'garden.round', id: 'friday' },
    ],
    asker: [{ type: 'garden.season', id: 'spring' }],
    isAdded: false,
    same: false,
  },
  {
    name: 'older work that shares a subject',
    asked: [
      { type: 'garden.season', id: 'spring' },
      { type: 'garden.plot', id: 'north' },
    ],
    asker: [{ type: 'garden.season', id: 'spring' }],
    isAdded: false,
    same: true,
  },
  {
    name: 'older work that shares no subject',
    asked: [{ type: 'garden.season', id: 'autumn' }],
    asker: [{ type: 'garden.season', id: 'spring' }],
    isAdded: false,
    same: false,
  },
] as const)('#isSameWork answers $same for $name', (row) => {
  const asked = { cause: row.asked };
  const asker = { cause: row.asker, isAdded: row.isAdded };

  expect(isSameWork(asked, asker, new Set(['garden.round']))).toBe(row.same);
});
