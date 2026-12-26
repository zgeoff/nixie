import { expect, test } from 'bun:test';
import { toTagged } from '@zgeoff/std';
import type { ActionID } from '../types.ts';
import { createCauseGrants } from './create-cause-grants.ts';

test('#abortRunning aborts each run whose cause holds an erased subject, once, and a run begun after it goes on', () => {
  const grants = createCauseGrants();
  const north = { type: 'garden.bed', id: 'north' };
  const south = { type: 'garden.bed', id: 'south' };
  const inNorth = grants.startRun([north]);
  const inSouth = grants.startRun([south]);

  grants.abortRunning([north], null);

  const after = grants.startRun([north]);

  expect([inNorth.signal.aborted, inSouth.signal.aborted, after.signal.aborted]).toStrictEqual([
    true,
    false,
    false,
  ]);
});

test('#abortRunning leaves a run that an abort listener begins in the same cause', () => {
  const grants = createCauseGrants();
  const north = { type: 'garden.bed', id: 'north' };
  const first = grants.startRun([north]);
  const begun: ReturnType<typeof grants.startRun>[] = [];

  first.signal.addEventListener('abort', () => {
    begun.push(grants.startRun([north]));
  });

  grants.abortRunning([north], null);

  expect(
    begun.map((next) => ({ aborted: next.signal.aborted, erased: next.erased })),
  ).toStrictEqual([{ aborted: false, erased: [] }]);
});

test('#abortRunning tells each run what was erased, whatever its cause', () => {
  const grants = createCauseGrants();
  const north = { type: 'garden.bed', id: 'north' };
  const run = grants.startRun([{ type: 'garden.bed', id: 'south' }]);

  grants.abortRunning([north], null);

  expect(run.erased).toStrictEqual([north]);
});

test('#abortRunning leaves the run of the action that forgot', () => {
  const grants = createCauseGrants();
  const north = { type: 'garden.bed', id: 'north' };
  const run = grants.startRun([north]);
  const actionID = toTagged<ActionID>('action-1');

  run.actionID = actionID;

  grants.abortRunning([north], actionID);

  expect({ aborted: run.signal.aborted, erased: run.erased }).toStrictEqual({
    aborted: false,
    erased: [],
  });
});

test('#abortRunning leaves a run that ended', () => {
  const grants = createCauseGrants();
  const north = { type: 'garden.bed', id: 'north' };
  const run = grants.startRun([north]);

  grants.endRun(run);
  grants.abortRunning([north], null);

  expect(run.signal.aborted).toBe(false);
});

test('#abortRunning aborts the run of the action it names, and no other', () => {
  const grants = createCauseGrants();
  const named = grants.startRun([]);
  const other = grants.startRun([]);

  named.claimedID = toTagged<ActionID>('action-1');
  other.claimedID = toTagged<ActionID>('action-2');

  grants.abortRunning([{ type: 'kernel.action', id: 'action-1' }], null);

  expect([named.signal.aborted, other.signal.aborted]).toStrictEqual([true, false]);
});
