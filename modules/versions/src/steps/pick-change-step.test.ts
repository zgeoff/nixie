import { expect, test } from 'bun:test';
import { pickChangeStep } from './pick-change-step.ts';

test.each([
  {
    title: 'missing for no item',
    item: null,
    base: 1,
    request: { kind: 'retire' },
    step: 'missing',
  },
  {
    title: 'missing for a forgotten item',
    item: { version: 2, isRetired: false, isForgotten: true },
    base: 2,
    request: { kind: 'retire' },
    step: 'missing',
  },
  {
    title: 'stale for an older base',
    item: { version: 3, isRetired: false, isForgotten: false },
    base: 2,
    request: { kind: 'edit', isSameBody: false },
    step: 'stale',
  },
  {
    title: 'stale for a newer base',
    item: { version: 3, isRetired: false, isForgotten: false },
    base: 4,
    request: { kind: 'restore' },
    step: 'stale',
  },
  {
    title: 'unchanged for an edit to the same body',
    item: { version: 1, isRetired: false, isForgotten: false },
    base: 1,
    request: { kind: 'edit', isSameBody: true },
    step: 'unchanged',
  },
  {
    title: 'apply for an edit to a new body',
    item: { version: 1, isRetired: false, isForgotten: false },
    base: 1,
    request: { kind: 'edit', isSameBody: false },
    step: 'apply',
  },
  {
    title: 'apply for an edit of a retired item',
    item: { version: 1, isRetired: true, isForgotten: false },
    base: 1,
    request: { kind: 'edit', isSameBody: false },
    step: 'apply',
  },
  {
    title: 'unchanged for a retire of a retired item',
    item: { version: 1, isRetired: true, isForgotten: false },
    base: 1,
    request: { kind: 'retire' },
    step: 'unchanged',
  },
  {
    title: 'apply for a retire of an active item',
    item: { version: 1, isRetired: false, isForgotten: false },
    base: 1,
    request: { kind: 'retire' },
    step: 'apply',
  },
  {
    title: 'unchanged for a restore of an active item',
    item: { version: 1, isRetired: false, isForgotten: false },
    base: 1,
    request: { kind: 'restore' },
    step: 'unchanged',
  },
  {
    title: 'apply for a restore of a retired item',
    item: { version: 1, isRetired: true, isForgotten: false },
    base: 1,
    request: { kind: 'restore' },
    step: 'apply',
  },
  {
    title: 'unchanged for a flag already on',
    item: { version: 1, isRetired: false, isForgotten: false },
    base: 1,
    request: { kind: 'flag', isOn: true, on: true },
    step: 'unchanged',
  },
  {
    title: 'apply for a flag turned off',
    item: { version: 1, isRetired: false, isForgotten: false },
    base: 1,
    request: { kind: 'flag', isOn: true, on: false },
    step: 'apply',
  },
] as const)('it picks $step: $title', (row) => {
  expect(pickChangeStep(row.item, row.base, row.request)).toBe(row.step);
});
