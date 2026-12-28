import { expect, test } from 'bun:test';
import {
  PARTIAL_DETAIL,
  STAGED_DETAIL,
  UNKEYED_DETAIL,
  pickInstallationGate,
} from './pick-installation-gate.ts';

test.each([
  { step: 'stage', state: 'empty', gate: { kind: 'create' } },
  { step: 'start', state: 'active', gate: { kind: 'open' } },
  { step: 'setup', state: 'staged', gate: { kind: 'open' } },
  {
    step: 'start',
    state: 'empty',
    gate: {
      kind: 'refused',
      reason: 'not-installed',
      detail: 'the store holds no installation; install it first',
    },
  },
  {
    step: 'stage',
    state: 'active',
    gate: { kind: 'refused', reason: 'already-installed', detail: 'installation inst-7 exists' },
  },
  {
    step: 'stage',
    state: 'staged',
    gate: { kind: 'refused', reason: 'staged', detail: STAGED_DETAIL },
  },
  {
    step: 'start',
    state: 'staged',
    gate: { kind: 'refused', reason: 'staged', detail: STAGED_DETAIL },
  },
  {
    step: 'setup',
    state: 'empty',
    gate: { kind: 'refused', reason: 'not-staged', detail: 'the store has no staged installation' },
  },
  {
    step: 'setup',
    state: 'active',
    gate: {
      kind: 'refused',
      reason: 'not-staged',
      detail: 'the installation is active. Start it instead',
    },
  },
  {
    step: 'stage',
    state: 'partial',
    gate: { kind: 'refused', reason: 'partial', detail: PARTIAL_DETAIL },
  },
  {
    step: 'start',
    state: 'partial',
    gate: { kind: 'refused', reason: 'partial', detail: PARTIAL_DETAIL },
  },
  {
    step: 'setup',
    state: 'partial',
    gate: { kind: 'refused', reason: 'partial', detail: PARTIAL_DETAIL },
  },
  {
    step: 'start',
    state: 'unkeyed',
    gate: { kind: 'refused', reason: 'key', detail: UNKEYED_DETAIL },
  },
  {
    step: 'setup',
    state: 'unkeyed',
    gate: { kind: 'refused', reason: 'key', detail: UNKEYED_DETAIL },
  },
] as const)('it gives $step on a $state store $gate.kind', (row) => {
  expect(pickInstallationGate(row.step, row.state, 'inst-7')).toStrictEqual(row.gate);
});
