import { expect, test } from 'bun:test';
import { pickMarkStep } from './pick-mark-step.ts';
import type { HeldItem } from './types.ts';

test.each([
  [
    'an item out of reach',
    { held: [], isSystem: true },
    1,
    { kind: 'missing', itemIDs: ['bed-1'] },
  ],
  [
    'a version that moved on',
    { held: [['bed-1', { agentID: 'juniper', isSystem: false, isOwn: true }]], isSystem: true },
    2,
    { kind: 'stale', itemIDs: ['bed-1'] },
  ],
  [
    'another agent system item made agent level',
    { held: [['bed-1', { agentID: 'juniper', isSystem: true, isOwn: false }]], isSystem: false },
    1,
    { kind: 'not-own', itemIDs: ['bed-1'] },
  ],
  [
    'an item that is as asked already',
    { held: [['bed-1', { agentID: 'juniper', isSystem: true, isOwn: false }]], isSystem: true },
    1,
    { kind: 'apply', items: [] },
  ],
  [
    'an item that is as asked already, at a version that moved on',
    { held: [['bed-1', { agentID: 'juniper', isSystem: true, isOwn: false }]], isSystem: true },
    2,
    { kind: 'apply', items: [] },
  ],
  [
    'the caller own item',
    { held: [['bed-1', { agentID: 'juniper', isSystem: false, isOwn: true }]], isSystem: true },
    1,
    { kind: 'apply', items: [{ itemID: 'bed-1', version: 1 }] },
  ],
] as const)('it picks a step for %s', (_name, facts, version, expected) => {
  const step = pickMarkStep([{ itemID: 'bed-1', version: 1 }], {
    held: new Map<string, HeldItem>(facts.held),
    versions: new Map([['bed-1', version]]),
    isSystem: facts.isSystem,
  });

  expect(step).toStrictEqual(expected);
});
