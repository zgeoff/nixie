import { expect, test } from 'bun:test';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildTestService } from '../test-utils/build-test-service.ts';
import type { Scope } from '../types.ts';
import { collectServices } from './collect-services.ts';

interface PostScope extends Scope {
  readonly name: 'post';
  readonly tables: object;
  readonly subjects: never;
}

function setupTest() {
  const define = defineFeature<object>();

  const buildFeature = (name: string) =>
    define({ name, subjects: {}, migrations: [] }).feature({ operations: {} });

  return { buildFeature };
}

test('it refuses two services under one key', () => {
  const ctx = setupTest();

  expect(
    collectServices(
      [buildTestService({ key: 'notes' }).service, buildTestService({ key: 'notes' }).service],
      [ctx.buildFeature('garden')],
    ),
  ).toStrictEqual({ kind: 'refused', issue: 'two services have the key notes' });
});

test('it refuses a service whose key a feature takes as its name', () => {
  const ctx = setupTest();

  expect(
    collectServices([buildTestService({ key: 'garden' }).service], [ctx.buildFeature('garden')]),
  ).toStrictEqual({
    kind: 'refused',
    issue: 'the service garden and a feature share the name garden',
  });
});

test('it refuses a service whose owner takes another name', () => {
  const ctx = setupTest();
  const notes = buildTestService({ key: 'notes', owner: ctx.buildFeature('jotter') });

  expect(collectServices([notes.service], [ctx.buildFeature('garden')])).toStrictEqual({
    kind: 'refused',
    issue: 'name the owner of the service notes notes, not jotter',
  });
});

test("it installs a service's owner before the features, with the uses it lists", () => {
  const ctx = setupTest();
  const stamps = buildTestService({ key: 'stamps' });
  const use = stamps.buildUse<PostScope>();

  const owner = defineFeature<object>()({
    name: 'post',
    subjects: {},
    migrations: [],
    uses: { stamps: use },
  }).feature({ operations: {} });

  const garden = ctx.buildFeature('garden');

  expect(
    collectServices([stamps.service, buildTestService({ key: 'post', owner }).service], [garden]),
  ).toStrictEqual({
    kind: 'collected',
    owners: [owner, garden],
    uses: new Map([
      ['stamps', [{ feature: 'post', use }]],
      ['post', []],
    ]),
    rowNames: [],
  });
});

test("it collects the names each service's uses install beside operations", () => {
  const ctx = setupTest();

  const stamps = buildTestService({
    key: 'stamps',
    listRowNames: (uses) => uses.map((installed) => `${installed.feature}.stamped`),
  });

  const use = stamps.buildUse<PostScope>();

  const post = defineFeature<object>()({
    name: 'post',
    subjects: {},
    migrations: [],
    uses: { stamps: use },
  }).feature({ operations: {} });

  const garden = ctx.buildFeature('garden');

  expect(collectServices([stamps.service], [post, garden])).toStrictEqual({
    kind: 'collected',
    owners: [post, garden],
    uses: new Map([['stamps', [{ feature: 'post', use }]]]),
    rowNames: ['post.stamped'],
  });
});
