import { expect, test } from 'bun:test';
import {
  PARTIAL_DETAIL,
  STAGED_DETAIL,
  UNKEYED_DETAIL,
  pickInstallationGate,
} from './pick-installation-gate.ts';

test.each([
  { step: 'install', state: 'empty', gate: { kind: 'create', state: 'active' } },
  { step: 'stage', state: 'empty', gate: { kind: 'create', state: 'staged' } },
  { step: 'start', state: 'active', gate: { kind: 'open' } },
  { step: 'conversion', state: 'staged', gate: { kind: 'open' } },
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
    step: 'install',
    state: 'active',
    gate: { kind: 'refused', reason: 'already-installed', detail: 'installation inst-7 exists' },
  },
  {
    step: 'stage',
    state: 'active',
    gate: { kind: 'refused', reason: 'already-installed', detail: 'installation inst-7 exists' },
  },
  {
    step: 'install',
    state: 'staged',
    gate: { kind: 'refused', reason: 'staged', detail: STAGED_DETAIL },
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
    step: 'conversion',
    state: 'empty',
    gate: { kind: 'refused', reason: 'not-staged', detail: 'no import staged this store' },
  },
  {
    step: 'conversion',
    state: 'active',
    gate: {
      kind: 'refused',
      reason: 'not-staged',
      detail: 'the import is activated; start the installation instead',
    },
  },
  {
    step: 'install',
    state: 'partial',
    gate: { kind: 'refused', reason: 'partial', detail: PARTIAL_DETAIL },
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
    step: 'conversion',
    state: 'partial',
    gate: { kind: 'refused', reason: 'partial', detail: PARTIAL_DETAIL },
  },
  {
    step: 'start',
    state: 'unkeyed',
    gate: { kind: 'refused', reason: 'key', detail: UNKEYED_DETAIL },
  },
  {
    step: 'conversion',
    state: 'unkeyed',
    gate: { kind: 'refused', reason: 'key', detail: UNKEYED_DETAIL },
  },
] as const)('it gives $step on a $state store $gate.kind', (row) => {
  expect(pickInstallationGate(row.step, row.state, 'inst-7')).toStrictEqual(row.gate);
});
