import { expect, test } from 'bun:test';
import { systemClock } from '@zgeoff/std';
import { listNixieSurfaces } from '../../loop/list-nixie-surfaces.ts';
import { buildNixie } from '../build-nixie.ts';
import { systemIDs } from '../system-ids.ts';
import type { NixieParts } from '../types.ts';
import { buildMockActors } from './build-mock-actors.ts';
import { buildShedFeature } from './build-shed-feature.ts';
import { buildTestNixie } from './build-test-nixie.ts';

function setupTest() {
  const actors = buildMockActors();
  const parts: NixieParts = { homeZone: 'UTC', clock: systemClock, ids: systemIDs, log: () => {} };

  return { actors, parts, standard: buildNixie(actors, parts) };
}

test('it builds the standard distribution when the test adds and picks nothing', () => {
  const ctx = setupTest();
  const nixie = buildTestNixie(ctx.actors, ctx.parts);

  expect({
    features: nixie.plan.features.map((feature) => feature.name),
    rows: nixie.capabilities.rows,
  }).toStrictEqual({
    features: ctx.standard.plan.features.map((feature) => feature.name),
    rows: ctx.standard.capabilities.rows,
  });
});

test("it installs an added feature and its row after the distribution's own", () => {
  const ctx = setupTest();

  const nixie = buildTestNixie(ctx.actors, ctx.parts, () => ({
    features: [buildShedFeature()],
    rows: { 'shed.open': ['you'] },
  }));

  expect({
    features: nixie.plan.features.map((feature) => feature.name),
    rows: nixie.capabilities.rows,
  }).toStrictEqual({
    features: [...ctx.standard.plan.features.map((feature) => feature.name), 'shed'],
    rows: [...ctx.standard.capabilities.rows, 'shed.open'],
  });
});

test('it takes scripts out when the test picks surfaces without them and adds nothing', () => {
  const ctx = setupTest();

  const nixie = buildTestNixie(ctx.actors, ctx.parts, undefined, {
    listSurfaces: listNixieSurfaces,
    hasScripts: false,
  });

  expect(nixie.plan.features.map((feature) => feature.name)).toStrictEqual(
    ctx.standard.plan.features.map((feature) => feature.name).filter((name) => name !== 'scripts'),
  );
});
