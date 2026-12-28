import { expect, test } from 'bun:test';
import { pickActorChanges } from './pick-actor-changes.ts';

test.each([
  {
    name: 'the matching owner ID hides a conflicting earlier ID',
    other: { role: 'owner', id: 'former' },
  },
  {
    name: 'a retired role claims the owner ID',
    other: { role: 'helper', id: 'current' },
  },
])('it refuses before minting or relabelling when $name', (row) => {
  const changes = pickActorChanges({
    declared: [
      { role: 'owner', label: 'New label' },
      { role: 'assistant', label: 'Assistant' },
    ],
    stored: [{ role: 'owner', id: 'current', label: 'Owner' }],
    recorded: [row.other, { role: 'owner', id: 'current' }],
  });

  expect(changes).toStrictEqual({
    kind: 'refused',
    reason: 'installation',
    detail: "the installation's record of its actors is damaged; restore the store from a backup",
  });
});

test.each([
  {
    name: 'keeps repeated records of the same identity',
    facts: {
      declared: [{ role: 'owner', label: 'Owner' }],
      stored: [{ role: 'owner', id: 'current', label: 'Owner' }],
      recorded: [
        { role: 'owner', id: 'current' },
        { role: 'owner', id: 'current' },
      ],
    },
    changes: {
      kind: 'changes',
      mint: [],
      relabel: [],
      recorded: [
        { role: 'owner', id: 'current' },
        { role: 'owner', id: 'current' },
      ],
    },
  },
  {
    name: 'mints every declared role on a new installation',
    facts: {
      declared: [
        { role: 'owner', label: 'Owner' },
        { role: 'assistant', label: 'Assistant' },
      ],
      stored: [],
      recorded: [],
    },
    changes: {
      kind: 'changes',
      mint: [
        { role: 'owner', label: 'Owner' },
        { role: 'assistant', label: 'Assistant' },
      ],
      relabel: [],
      recorded: [],
    },
  },
  {
    name: 'changes nothing when every stored actor matches the plan',
    facts: {
      declared: [{ role: 'owner', label: 'Owner' }],
      stored: [{ role: 'owner', id: 'actor-owner-1', label: 'Owner' }],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
    changes: {
      kind: 'changes',
      mint: [],
      relabel: [],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
  },
  {
    name: 'mints a role new to the installation and keeps the stored ones',
    facts: {
      declared: [
        { role: 'owner', label: 'Owner' },
        { role: 'sign-in', label: 'Sign-in' },
      ],
      stored: [{ role: 'owner', id: 'actor-owner-1', label: 'Owner' }],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
    changes: {
      kind: 'changes',
      mint: [{ role: 'sign-in', label: 'Sign-in' }],
      relabel: [],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
  },
  {
    name: 'keeps a stored role the plan no longer declares',
    facts: {
      declared: [{ role: 'owner', label: 'Owner' }],
      stored: [
        { role: 'helper', id: 'actor-helper-1', label: 'Helper' },
        { role: 'owner', id: 'actor-owner-1', label: 'Owner' },
      ],
      recorded: [
        { role: 'owner', id: 'actor-owner-1' },
        { role: 'helper', id: 'actor-helper-1' },
      ],
    },
    changes: {
      kind: 'changes',
      mint: [],
      relabel: [],
      recorded: [
        { role: 'owner', id: 'actor-owner-1' },
        { role: 'helper', id: 'actor-helper-1' },
      ],
    },
  },
  {
    name: 'relabels a stored actor whose label the plan changed',
    facts: {
      declared: [{ role: 'owner', label: 'Household owner' }],
      stored: [{ role: 'owner', id: 'actor-owner-1', label: 'Owner' }],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
    changes: {
      kind: 'changes',
      mint: [],
      relabel: [{ role: 'owner', label: 'Household owner' }],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
  },
  {
    name: 'leaves a lost row alone while the plan no longer declares its role',
    facts: {
      declared: [{ role: 'owner', label: 'Owner' }],
      stored: [{ role: 'owner', id: 'actor-owner-1', label: 'Owner' }],
      recorded: [
        { role: 'owner', id: 'actor-owner-1' },
        { role: 'assistant', id: 'actor-assistant-1' },
      ],
    },
    changes: {
      kind: 'changes',
      mint: [],
      relabel: [],
      recorded: [
        { role: 'owner', id: 'actor-owner-1' },
        { role: 'assistant', id: 'actor-assistant-1' },
      ],
    },
  },
])('it $name', (row) => {
  expect(pickActorChanges(row.facts)).toStrictEqual(row.changes);
});

test.each([
  {
    name: 'the owner row is lost and only the assistant row remains',
    facts: {
      declared: [
        { role: 'owner', label: 'Owner' },
        { role: 'assistant', label: 'Assistant' },
      ],
      stored: [{ role: 'assistant', id: 'actor-assistant-1', label: 'Assistant' }],
      recorded: [
        { role: 'owner', id: 'actor-owner-1' },
        { role: 'assistant', id: 'actor-assistant-1' },
      ],
    },
    refusal: {
      kind: 'refused',
      reason: 'actors',
      detail:
        'the actor for the role owner is gone from the store; restore the store from a backup',
    },
  },
  {
    name: 'every actor row is lost',
    facts: {
      declared: [{ role: 'owner', label: 'Owner' }],
      stored: [],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
    refusal: {
      kind: 'refused',
      reason: 'actors',
      detail:
        'the actor for the role owner is gone from the store; restore the store from a backup',
    },
  },
  {
    name: 'the store holds an actor the installation never recorded',
    facts: {
      declared: [{ role: 'owner', label: 'Owner' }],
      stored: [
        { role: 'owner', id: 'actor-owner-1', label: 'Owner' },
        { role: 'stranger', id: 'actor-stranger-1', label: 'Stranger' },
      ],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
    refusal: {
      kind: 'refused',
      reason: 'actors',
      detail:
        'the store holds an actor for the role stranger that the installation never recorded; restore the store from a backup',
    },
  },
  {
    name: 'no role is declared',
    facts: { declared: [], stored: [], recorded: [] },
    refusal: { kind: 'refused', reason: 'installation', detail: 'declare at least one actor role' },
  },
  {
    name: 'a role is declared twice',
    facts: {
      declared: [
        { role: 'owner', label: 'Owner' },
        { role: 'owner', label: 'Second owner' },
      ],
      stored: [],
      recorded: [],
    },
    refusal: {
      kind: 'refused',
      reason: 'installation',
      detail: 'the role owner is declared twice',
    },
  },
  {
    name: 'a stored actor holds another ID than the recorded one',
    facts: {
      declared: [{ role: 'owner', label: 'Owner' }],
      stored: [{ role: 'owner', id: 'actor-owner-9', label: 'Owner' }],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
    refusal: {
      kind: 'refused',
      reason: 'actors',
      detail:
        'the store holds another ID for the role owner than the installation recorded; restore the store from a backup',
    },
  },
] as const)('it refuses when $name', (row) => {
  expect(pickActorChanges(row.facts)).toStrictEqual(row.refusal);
});
