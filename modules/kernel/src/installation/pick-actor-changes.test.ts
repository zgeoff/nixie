import { expect, test } from 'bun:test';
import { pickActorChanges } from './pick-actor-changes.ts';

test.each([
  {
    name: 'mints every declared role on a new installation',
    facts: {
      declared: [
        { role: 'owner', label: 'Owner' },
        { role: 'assistant', label: 'Assistant' },
      ],
      imported: [],
      stored: [],
      recorded: [],
    },
    changes: {
      kind: 'changes',
      insert: [],
      mint: [
        { role: 'owner', label: 'Owner' },
        { role: 'assistant', label: 'Assistant' },
      ],
      relabel: [],
      recorded: [],
    },
  },
  {
    name: 'writes imported actors with their IDs and the declared labels, and mints the rest',
    facts: {
      declared: [
        { role: 'owner', label: 'Owner' },
        { role: 'assistant', label: 'Assistant' },
      ],
      imported: [{ role: 'owner', id: 'actor-owner-1', label: 'Old owner' }],
      stored: [],
      recorded: [],
    },
    changes: {
      kind: 'changes',
      insert: [{ role: 'owner', id: 'actor-owner-1', label: 'Owner' }],
      mint: [{ role: 'assistant', label: 'Assistant' }],
      relabel: [],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
  },
  {
    name: 'changes nothing when every stored actor matches the plan',
    facts: {
      declared: [{ role: 'owner', label: 'Owner' }],
      imported: [{ role: 'owner', id: 'actor-owner-1', label: 'Owner' }],
      stored: [{ role: 'owner', id: 'actor-owner-1', label: 'Owner' }],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
    changes: {
      kind: 'changes',
      insert: [],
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
      imported: [],
      stored: [{ role: 'owner', id: 'actor-owner-1', label: 'Owner' }],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
    changes: {
      kind: 'changes',
      insert: [],
      mint: [{ role: 'sign-in', label: 'Sign-in' }],
      relabel: [],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
  },
  {
    name: 'keeps a stored role the plan no longer declares',
    facts: {
      declared: [{ role: 'owner', label: 'Owner' }],
      imported: [],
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
      insert: [],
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
      imported: [],
      stored: [{ role: 'owner', id: 'actor-owner-1', label: 'Owner' }],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
    changes: {
      kind: 'changes',
      insert: [],
      mint: [],
      relabel: [{ role: 'owner', label: 'Household owner' }],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
  },
  {
    name: 'restores a lost actor from an imported one with its ID',
    facts: {
      declared: [
        { role: 'owner', label: 'Owner' },
        { role: 'assistant', label: 'Assistant' },
      ],
      imported: [{ role: 'owner', id: 'actor-owner-1', label: 'Owner' }],
      stored: [{ role: 'assistant', id: 'actor-assistant-1', label: 'Assistant' }],
      recorded: [
        { role: 'owner', id: 'actor-owner-1' },
        { role: 'assistant', id: 'actor-assistant-1' },
      ],
    },
    changes: {
      kind: 'changes',
      insert: [{ role: 'owner', id: 'actor-owner-1', label: 'Owner' }],
      mint: [],
      relabel: [],
      recorded: [
        { role: 'owner', id: 'actor-owner-1' },
        { role: 'assistant', id: 'actor-assistant-1' },
      ],
    },
  },
  {
    name: 'leaves a lost row alone while the plan no longer declares its role',
    facts: {
      declared: [{ role: 'owner', label: 'Owner' }],
      imported: [],
      stored: [{ role: 'owner', id: 'actor-owner-1', label: 'Owner' }],
      recorded: [
        { role: 'owner', id: 'actor-owner-1' },
        { role: 'assistant', id: 'actor-assistant-1' },
      ],
    },
    changes: {
      kind: 'changes',
      insert: [],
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
      imported: [],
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
        'the actor for the role owner is gone from the store; restore it from a backup, or start with its ID as an imported actor',
    },
  },
  {
    name: 'every actor row is lost',
    facts: {
      declared: [{ role: 'owner', label: 'Owner' }],
      imported: [],
      stored: [],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
    refusal: {
      kind: 'refused',
      reason: 'actors',
      detail:
        'the actor for the role owner is gone from the store; restore it from a backup, or start with its ID as an imported actor',
    },
  },
  {
    name: 'an imported ID differs from the stored one',
    facts: {
      declared: [{ role: 'owner', label: 'Owner' }],
      imported: [{ role: 'owner', id: 'actor-owner-2', label: 'Owner' }],
      stored: [{ role: 'owner', id: 'actor-owner-1', label: 'Owner' }],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
    refusal: {
      kind: 'refused',
      reason: 'actors',
      detail: 'the store keeps another ID for the role owner',
    },
  },
  {
    name: 'the store holds an actor the installation never recorded',
    facts: {
      declared: [{ role: 'owner', label: 'Owner' }],
      imported: [],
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
    name: 'an imported ID belongs to another stored role',
    facts: {
      declared: [
        { role: 'owner', label: 'Owner' },
        { role: 'assistant', label: 'Assistant' },
      ],
      imported: [{ role: 'assistant', id: 'actor-owner-1', label: 'Assistant' }],
      stored: [{ role: 'owner', id: 'actor-owner-1', label: 'Owner' }],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
    refusal: {
      kind: 'refused',
      reason: 'actors',
      detail: 'the ID given for the role assistant belongs to another role',
    },
  },
  {
    name: 'an imported role is not declared',
    facts: {
      declared: [{ role: 'owner', label: 'Owner' }],
      imported: [{ role: 'gardener', id: 'actor-gardener-1', label: 'Gardener' }],
      stored: [],
      recorded: [],
    },
    refusal: {
      kind: 'refused',
      reason: 'actors',
      detail: 'the imported role gardener is not one this distribution declares',
    },
  },
  {
    name: 'a role is imported twice',
    facts: {
      declared: [{ role: 'owner', label: 'Owner' }],
      imported: [
        { role: 'owner', id: 'actor-owner-1', label: 'Owner' },
        { role: 'owner', id: 'actor-owner-2', label: 'Owner' },
      ],
      stored: [],
      recorded: [],
    },
    refusal: { kind: 'refused', reason: 'actors', detail: 'the role owner is imported twice' },
  },
  {
    name: 'two imported roles share an ID',
    facts: {
      declared: [
        { role: 'owner', label: 'Owner' },
        { role: 'assistant', label: 'Assistant' },
      ],
      imported: [
        { role: 'owner', id: 'actor-shared-1', label: 'Owner' },
        { role: 'assistant', id: 'actor-shared-1', label: 'Assistant' },
      ],
      stored: [],
      recorded: [],
    },
    refusal: {
      kind: 'refused',
      reason: 'actors',
      detail: 'the role assistant is imported with an ID another role has',
    },
  },
  {
    name: 'no role is declared',
    facts: { declared: [], imported: [], stored: [], recorded: [] },
    refusal: { kind: 'refused', reason: 'installation', detail: 'declare at least one actor role' },
  },
  {
    name: 'a role is declared twice',
    facts: {
      declared: [
        { role: 'owner', label: 'Owner' },
        { role: 'owner', label: 'Second owner' },
      ],
      imported: [],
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
    name: 'a lost actor is restored with another ID than the recorded one',
    facts: {
      declared: [{ role: 'owner', label: 'Owner' }],
      imported: [{ role: 'owner', id: 'actor-owner-2', label: 'Owner' }],
      stored: [],
      recorded: [{ role: 'owner', id: 'actor-owner-1' }],
    },
    refusal: {
      kind: 'refused',
      reason: 'actors',
      detail: 'the imported ID for the role owner is not the one this installation recorded',
    },
  },
  {
    name: 'a lost actor is restored with the recorded ID of another role',
    facts: {
      declared: [
        { role: 'owner', label: 'Owner' },
        { role: 'assistant', label: 'Assistant' },
      ],
      imported: [{ role: 'owner', id: 'actor-assistant-1', label: 'Owner' }],
      stored: [],
      recorded: [
        { role: 'owner', id: 'actor-assistant-1' },
        { role: 'assistant', id: 'actor-assistant-1' },
      ],
    },
    refusal: {
      kind: 'refused',
      reason: 'actors',
      detail:
        'the actor for the role assistant is gone from the store; restore it from a backup, or start with its ID as an imported actor',
    },
  },
  {
    name: 'a stored actor holds another ID than the recorded one',
    facts: {
      declared: [{ role: 'owner', label: 'Owner' }],
      imported: [],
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
