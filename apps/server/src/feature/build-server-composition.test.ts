import { expect, test } from 'bun:test';
import { speechProvider } from '../call/speech-provider';
import { voiceFeature } from '../call/voice-feature';
import { MissingPartError } from '../part/missing-part-error';
import { PartPlanError } from '../part/part-plan-error';
import { planPartOrder } from '../part/plan-part-order';
import { planParts } from '../part/plan-parts';
import { buildServerComposition } from './build-server-composition';
import { serverAssembly } from './server-assembly';

test.each([
  { name: 'speech', reader: 'voice' },
  { name: 'ring_delivery', reader: 'voice' },
  { name: 'payment_cards', reader: 'wallet' },
])('it names the consumer and missing $name before starting a server', (row) => {
  const providers = serverAssembly.providers.filter((provider) => provider.name !== row.name);

  expect(() => buildServerComposition({ ...serverAssembly, providers })).toThrowWithMessage(
    MissingPartError,
    new RegExp(`${row.reader}.*${row.name}`, 'u'),
  );
});

test('it rejects two providers for speech before configuration', () => {
  const providers = [...serverAssembly.providers, speechProvider];

  expect(() => buildServerComposition({ ...serverAssembly, providers })).toThrowWithMessage(
    PartPlanError,
    /duplicate providers for speech/u,
  );
});

test('it rejects a repeated feature before installing its history or actions', () => {
  const features = [...serverAssembly.features, voiceFeature];

  expect(() => buildServerComposition({ ...serverAssembly, features })).toThrowWithMessage(
    PartPlanError,
    /duplicate feature for voice/u,
  );
});

test('it plans a server without voice, its providers or its workers', () => {
  const composition = buildServerComposition({
    features: serverAssembly.features.filter((feature) => feature.id !== 'voice'),
    providers: serverAssembly.providers.filter((provider) => provider.feature !== 'voice'),
  });

  const plan = planParts(
    [],
    [
      { name: 'inputs', needs: [], start: () => Promise.reject(new Error('not started')) },
      ...composition.declarations,
    ],
    composition.absent,
  );

  const order = planPartOrder(plan.parts, plan.leftOut);

  expect(order.map((part) => part.name)).toContain('ready');

  expect(
    composition.declarations
      .map((part) => part.name)
      .filter((name) => /^(?:voice|speech|ring_delivery|calls_sweep)/u.test(name)),
  ).toStrictEqual([]);
});

test('it orders consumers after their providers regardless of the declaration order', () => {
  const composition = buildServerComposition({
    features: serverAssembly.features.toReversed(),
    providers: serverAssembly.providers.toReversed(),
  });

  const plan = planParts(
    ['voice', 'vault', 'wallet', 'computer'],
    [
      { name: 'inputs', needs: [], start: () => Promise.reject(new Error('not started')) },
      ...composition.declarations,
    ],
  );

  const names = planPartOrder(plan.parts, plan.leftOut).map((part) => part.name);

  expect(
    names.filter((name) => ['vault', 'payment_cards', 'wallet', 'actions'].includes(name)),
  ).toStrictEqual(['vault', 'payment_cards', 'wallet', 'actions']);

  expect(names.filter((name) => ['speech', 'voice', 'actions'].includes(name))).toStrictEqual([
    'speech',
    'voice',
    'actions',
  ]);
});

test('it refuses to omit readers for stored proposals', () => {
  const features = serverAssembly.features.filter((feature) => feature.id !== 'always');

  expect(() => buildServerComposition({ ...serverAssembly, features })).toThrowWithMessage(
    PartPlanError,
    /missing readers for stored proposals/u,
  );
});

test('it registers device session hooks before call hooks when both features are enabled', () => {
  const composition = buildServerComposition(serverAssembly);

  const plan = planParts(
    ['devices', 'voice'],
    [
      { name: 'inputs', needs: [], start: () => Promise.reject(new Error('not started')) },
      ...composition.declarations,
    ],
  );

  const order = planPartOrder(plan.parts, plan.leftOut).map((part) => part.name);

  expect(order.filter((name) => name === 'voice' || name === 'device_streams')).toStrictEqual([
    'device_streams',
    'voice',
  ]);
});

test('it refuses a replacement history for calls', () => {
  const features = serverAssembly.features.map((feature) =>
    feature.id === 'voice' ? { ...feature, history: { projections: [] } } : feature,
  );

  expect(() => buildServerComposition({ ...serverAssembly, features })).toThrowWithMessage(
    PartPlanError,
    /cannot replace stored history for voice/u,
  );
});
