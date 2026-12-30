import { expect, test } from 'bun:test';
import { systemClock } from '@zgeoff/std';
import { buildNixie } from '../build-nixie.ts';
import { systemIDs } from '../system-ids.ts';
import type { NixieParts } from '../types.ts';
import { buildMockActors } from './build-mock-actors.ts';
import { wireTestNixie } from './wire-test-nixie.ts';

function setupTest() {
  const actors = buildMockActors();
  const parts: NixieParts = { homeZone: 'UTC', clock: systemClock, ids: systemIDs, log: () => {} };

  return { actors, parts, standard: buildNixie(actors, parts) };
}

test('it wires the same features and rows as the standard distribution when the test adds nothing', () => {
  const ctx = setupTest();
  const wired = wireTestNixie(ctx.actors, ctx.parts);

  expect({
    features: wired.nixie.plan.features.map((feature) => feature.name),
    rows: wired.nixie.capabilities.rows,
    callers: wired.nixie.capabilities.callers,
    conversation: wired.reach.forKind('conversation'),
  }).toStrictEqual({
    features: ctx.standard.plan.features.map((feature) => feature.name),
    rows: ctx.standard.capabilities.rows,
    callers: ctx.standard.capabilities.callers,
    conversation: ctx.standard.capabilities.forKind('conversation'),
  });
});
