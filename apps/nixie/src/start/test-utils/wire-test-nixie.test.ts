import { expect, test } from 'bun:test';
import { systemClock } from '@zgeoff/std';
import { listNixieSurfaces } from '../../loop/list-nixie-surfaces.ts';
import { buildNixie } from '../build-nixie.ts';
import { systemIDs } from '../system-ids.ts';
import type { NixieParts } from '../types.ts';
import { buildMockActors } from './build-mock-actors.ts';
import { buildShedFeature } from './build-shed-feature.ts';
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

test('it gives an added operation only to the callers its row names', () => {
  const ctx = setupTest();

  const wired = wireTestNixie(ctx.actors, ctx.parts, () => ({
    features: [buildShedFeature()],
    rows: { 'shed.open': ['tasks', 'gardener'] },
  }));

  expect({
    tasks: wired.reach.forKind('tasks').includes('shed.open'),
    grantable: wired.reach.listGrantable().includes('shed.open'),
    conversation: wired.reach.forKind('conversation').includes('shed.open'),
    isGardenerNamed: wired.reach.isKindNamed('gardener'),
    lastFeature: wired.reach.listFeatures().at(-1)?.name,
  }).toStrictEqual({
    tasks: true,
    grantable: true,
    conversation: false,
    isGardenerNamed: true,
    lastFeature: 'shed',
  });
});

test('it hands back the surfaces that the test picks in place of the standard ones', () => {
  const ctx = setupTest();

  const wired = wireTestNixie(ctx.actors, ctx.parts, undefined, {
    listSurfaces: (execute) => [execute.surface],
    hasScripts: true,
  });

  expect(wired.surfaces.map((surface) => surface.operations)).toStrictEqual([
    ['scripts.run', 'scripts.result', 'scripts.stop'],
  ]);
});

test('it takes out the scripts feature and every scripts row when the test picks no scripts', () => {
  const ctx = setupTest();

  const wired = wireTestNixie(ctx.actors, ctx.parts, undefined, {
    listSurfaces: listNixieSurfaces,
    hasScripts: false,
  });

  expect({
    features: wired.nixie.plan.features.map((feature) => feature.name),
    rows: wired.nixie.capabilities.rows,
  }).toStrictEqual({
    features: ctx.standard.plan.features
      .map((feature) => feature.name)
      .filter((name) => name !== 'scripts'),
    rows: ctx.standard.capabilities.rows.filter((name) => !name.startsWith('scripts')),
  });
});

test('it takes out only the row that the test leaves missing, and keeps its feature', () => {
  const ctx = setupTest();

  const wired = wireTestNixie(ctx.actors, ctx.parts, undefined, {
    listSurfaces: listNixieSurfaces,
    hasScripts: true,
    missingRow: 'scripts.stop',
  });

  expect({
    features: wired.nixie.plan.features.map((feature) => feature.name),
    rows: wired.nixie.capabilities.rows,
  }).toStrictEqual({
    features: ctx.standard.plan.features.map((feature) => feature.name),
    rows: ctx.standard.capabilities.rows.filter((name) => name !== 'scripts.stop'),
  });
});
