import { expect, test } from 'bun:test';
import { isWidening } from './is-widening.ts';
import type { RuleChange } from './is-widening.ts';

test.each<[string, RuleChange, boolean]>([
  [
    'a new allow',
    { kind: 'write', after: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] } },
    true,
  ],
  [
    'a new ask',
    { kind: 'write', after: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] } },
    false,
  ],
  [
    'a new deny',
    { kind: 'write', after: { name: 'notes', ruling: 'deny', effects: ['notebook.write'] } },
    false,
  ],
  [
    'a retired ask',
    { kind: 'retire', before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] } },
    true,
  ],
  [
    'a retired deny',
    { kind: 'retire', before: { name: 'notes', ruling: 'deny', effects: ['notebook.write'] } },
    true,
  ],
  [
    'a retired allow',
    { kind: 'retire', before: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] } },
    false,
  ],
  [
    'a restored allow',
    { kind: 'restore', before: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] } },
    true,
  ],
  [
    'a restored ask',
    { kind: 'restore', before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] } },
    false,
  ],
  [
    'an ask made an allow',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
    },
    true,
  ],
  [
    'a deny made an ask',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'deny', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
    },
    true,
  ],
  [
    'an ask made a deny',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'deny', effects: ['notebook.write'] },
    },
    false,
  ],
  [
    'an ask with a new name and note',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
      after: { name: 'n', ruling: 'ask', effects: ['notebook.write'], note: 'x' },
    },
    false,
  ],
  [
    'an allow that lasts longer',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'allow', effects: ['notebook.write'], expiresAtMs: 10 },
      after: { name: 'notes', ruling: 'allow', effects: ['notebook.write'], expiresAtMs: 20 },
    },
    true,
  ],
  [
    'an allow that no longer expires',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'allow', effects: ['notebook.write'], expiresAtMs: 10 },
      after: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
    },
    true,
  ],
  [
    'an allow that ends sooner',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'allow', effects: ['notebook.write'], expiresAtMs: 20 },
      after: { name: 'notes', ruling: 'allow', effects: ['notebook.write'], expiresAtMs: 10 },
    },
    false,
  ],
  [
    'an ask that now expires',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'ask', effects: ['notebook.write'], expiresAtMs: 10 },
    },
    true,
  ],
  [
    'an ask that ends later',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'], expiresAtMs: 10 },
      after: { name: 'notes', ruling: 'ask', effects: ['notebook.write'], expiresAtMs: 20 },
    },
    false,
  ],
  [
    'an ask with other effects',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'ask', effects: ['notebook.read'] },
    },
    true,
  ],
  [
    'an allow with wider effects',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'allow', effects: ['notebook.*'] },
    },
    true,
  ],
  [
    'an allow with a new match made a deny',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'deny', effects: ['notebook.*'] },
    },
    false,
  ],
  [
    'an ask made a deny that expires',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'deny', effects: ['notebook.write'], expiresAtMs: 10 },
    },
    true,
  ],
  [
    'an ask made a deny that ends sooner',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'], expiresAtMs: 20 },
      after: { name: 'notes', ruling: 'deny', effects: ['notebook.write'], expiresAtMs: 10 },
    },
    true,
  ],
  [
    'an ask made a deny that ends later',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'ask', effects: ['notebook.write'], expiresAtMs: 10 },
      after: { name: 'notes', ruling: 'deny', effects: ['notebook.write'], expiresAtMs: 20 },
    },
    false,
  ],
  [
    'an allow made an ask that expires',
    {
      kind: 'edit',
      before: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
      after: { name: 'notes', ruling: 'ask', effects: ['notebook.write'], expiresAtMs: 10 },
    },
    false,
  ],
])('it reads %s as widening: %p', (_title, change, expected) => {
  expect(isWidening(change)).toBe(expected);
});
