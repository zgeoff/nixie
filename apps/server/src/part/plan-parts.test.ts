import { expect, test } from 'bun:test';
import { PartPlanError } from './part-plan-error';
import { planParts } from './plan-parts';
import type { PartPlan } from './plan-parts';
import { startPartGraph } from './start-part-graph';

interface Values {
  core: string;
  extra: string;
  feat: string;
}

test('it leaves out a part whose feature is off', () => {
  const plan = planParts<Values>(
    ['voice'],
    [
      { name: 'core', needs: [], start: () => Promise.resolve('core') },
      { name: 'feat', feature: 'google', needs: [], start: () => Promise.resolve('feat') },
    ],
  );

  expect(plan.parts.map((part) => part.name)).toStrictEqual(['core']);
  expect([...plan.leftOut]).toStrictEqual(['feat']);
});

test('it keeps a part whose feature is on', () => {
  const plan: PartPlan<Values> = planParts<Values>(
    ['google'],
    [
      { name: 'core', needs: [], start: () => Promise.resolve('core') },
      { name: 'feat', feature: 'google', needs: [], start: () => Promise.resolve('feat') },
    ],
  );

  expect(plan.parts.map((part) => part.name)).toStrictEqual(['core', 'feat']);
});

test.each([{ enabled: ['google'] }, { enabled: ['google', 'mcp'] }] as const)(
  'it rejects a direct dependency on another feature with $enabled enabled',
  (row) => {
    const features = row.enabled;

    expect(() =>
      planParts<Values>(features, [
        { name: 'extra', feature: 'mcp', needs: [], start: () => Promise.resolve('extra') },
        { name: 'feat', feature: 'google', needs: ['extra'], start: () => Promise.resolve('feat') },
      ]),
    ).toThrowWithMessage(PartPlanError, /google.*mcp/u);
  },
);

test('it keeps a dependency on another part of the same enabled feature', () => {
  const plan = planParts<Values>(
    ['google'],
    [
      { name: 'extra', feature: 'google', needs: [], start: () => Promise.resolve('extra') },
      { name: 'feat', feature: 'google', needs: ['extra'], start: () => Promise.resolve('feat') },
    ],
  );

  expect(plan.parts.map((part) => part.name)).toStrictEqual(['extra', 'feat']);
});

test('it fails when a core part lists a feature part in needs', () => {
  expect(() =>
    planParts<Values>(
      ['google'],
      [
        { name: 'feat', feature: 'google', needs: [], start: () => Promise.resolve('feat') },
        { name: 'core', needs: ['feat'], start: () => Promise.resolve('core') },
      ],
    ),
  ).toThrowWithMessage(Error, /core part core lists part feat of the google feature in needs/u);
});

test('it finds null for a part that a feature left out, and starts the rest', async () => {
  const graph = startPartGraph<Values>(
    [
      { name: 'feat', feature: 'google', needs: [], start: () => Promise.resolve('feat') },
      {
        name: 'core',
        needs: [],
        uses: ['feat'],
        start: (parts) => Promise.resolve(`core sees ${String(parts.find('feat'))}`),
      },
    ],
    { features: [] },
  );

  const core = await graph.waitFor('core');

  expect(core).toBe('core sees null');
});

test('it rejects two declarations of the same part', () => {
  expect(() =>
    planParts<Values>(
      [],
      [
        { name: 'core', needs: [], start: () => Promise.resolve('a') },
        { name: 'core', needs: [], start: () => Promise.resolve('b') },
      ],
    ),
  ).toThrowWithMessage(PartPlanError, /duplicate part core/u);
});
