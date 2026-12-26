import { expect, test } from 'bun:test';
import { pickInstallationState } from './pick-installation-state.ts';

test.each([
  {
    name: 'empty for a store with only tables',
    facts: { row: null, actorCount: 0, hasEvents: false, keyBound: false },
    state: 'empty',
  },
  {
    name: 'partial for a store with actors but no installation',
    facts: { row: null, actorCount: 2, hasEvents: false, keyBound: false },
    state: 'partial',
  },
  {
    name: 'partial for a store with events but no installation',
    facts: { row: null, actorCount: 0, hasEvents: true, keyBound: false },
    state: 'partial',
  },
  {
    name: 'partial for a store with a bound key but no installation',
    facts: { row: null, actorCount: 0, hasEvents: false, keyBound: true },
    state: 'partial',
  },
  {
    name: 'staged for a staged installation',
    facts: {
      row: {
        installationID: 'inst-staged',
        state: 'staged' as const,
        actors: [{ role: 'owner', id: 'actor-owner-1' }],
      },
      actorCount: 1,
      hasEvents: true,
      keyBound: true,
    },
    state: 'staged',
  },
  {
    name: 'active for an active installation, even with every actor gone',
    facts: {
      row: {
        installationID: 'inst-active',
        state: 'active' as const,
        actors: [{ role: 'owner', id: 'actor-owner-1' }],
      },
      actorCount: 0,
      hasEvents: false,
      keyBound: true,
    },
    state: 'active',
  },
  {
    name: 'unkeyed for an installation whose log lost its key check',
    facts: {
      row: {
        installationID: 'inst-active',
        state: 'active' as const,
        actors: [{ role: 'owner', id: 'actor-owner-1' }],
      },
      actorCount: 1,
      hasEvents: true,
      keyBound: false,
    },
    state: 'unkeyed',
  },
])('it reads $name', (row) => {
  expect(pickInstallationState(row.facts)).toBe(row.state);
});
