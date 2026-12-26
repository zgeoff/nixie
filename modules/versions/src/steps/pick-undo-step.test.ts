import { expect, test } from 'bun:test';
import { pickUndoStep } from './pick-undo-step.ts';

test.each([
  { title: 'a missing change', target: null, step: { kind: 'missing' } },
  {
    title: 'a change to a forgotten item',
    target: {
      kind: 'edit',
      version: 2,
      flag: null,
      isUndone: false,
      isLatest: true,
      isItemForgotten: true,
    },
    step: { kind: 'missing' },
  },
  {
    title: 'a change already undone',
    target: {
      kind: 'edit',
      version: 2,
      flag: null,
      isUndone: true,
      isLatest: false,
      isItemForgotten: false,
    },
    step: { kind: 'unchanged' },
  },
  {
    title: 'a change a later change followed',
    target: {
      kind: 'retire',
      version: 1,
      flag: null,
      isUndone: false,
      isLatest: false,
      isItemForgotten: false,
    },
    step: { kind: 'stale' },
  },
  {
    title: 'a write',
    target: {
      kind: 'write',
      version: 1,
      flag: null,
      isUndone: false,
      isLatest: true,
      isItemForgotten: false,
    },
    step: { kind: 'retire' },
  },
  {
    title: 'a retire',
    target: {
      kind: 'retire',
      version: 1,
      flag: null,
      isUndone: false,
      isLatest: true,
      isItemForgotten: false,
    },
    step: { kind: 'restore' },
  },
  {
    title: 'a restore',
    target: {
      kind: 'restore',
      version: 1,
      flag: null,
      isUndone: false,
      isLatest: true,
      isItemForgotten: false,
    },
    step: { kind: 'retire' },
  },
  {
    title: 'a flag turned on',
    target: {
      kind: 'flag',
      version: 1,
      flag: { name: 'pinned', on: true },
      isUndone: false,
      isLatest: true,
      isItemForgotten: false,
    },
    step: { kind: 'flag', name: 'pinned', on: false },
  },
  {
    title: 'an edit to version 4',
    target: {
      kind: 'edit',
      version: 4,
      flag: null,
      isUndone: false,
      isLatest: true,
      isItemForgotten: false,
    },
    step: { kind: 'edit', toVersion: 3 },
  },
] as const)('it undoes $title as $step.kind', (row) => {
  expect(pickUndoStep(row.target)).toStrictEqual(row.step);
});
