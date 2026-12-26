import { expect, test } from 'bun:test';
import type { WebModule } from '../modules/types.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { readForgetPlan } from './read-forget-plan.ts';

function setupTest() {
  const bed = { type: 'garden.bed', id: 'bed-1' };

  return {
    bed,
    plain: { operation: 'kernel.forget', input: { subject: bed } } as const,
    buildModule: (name: string, sentence: string): WebModule<string> => ({
      name,
      describeForget: () => Promise.resolve({ lines: [{ sentence, items: [] }] }),
    }),
  };
}

test("it asks every module, and gives each one's lines in turn", async () => {
  const ctx = setupTest();

  const plan = await readForgetPlan(
    buildStubNixie({}).nixie,
    [
      ctx.buildModule('seeds', '1 packet stays.'),
      { name: 'quiet' },
      ctx.buildModule('tools', 'A rake stays.'),
    ],
    ctx.bed,
  );

  expect(plan).toStrictEqual({
    lines: [
      { sentence: '1 packet stays.', items: [] },
      { sentence: 'A rake stays.', items: [] },
    ],
    unchecked: [],
    call: ctx.plain,
  });
});

test('it names a module that failed and one that never answered, and keeps what the others said', async () => {
  const ctx = setupTest();
  const timer = buildStubTimer();

  const reading = readForgetPlan(
    { ...buildStubNixie({}).nixie, startTimer: timer.startTimer },
    [
      ctx.buildModule('seeds', '1 packet stays.'),
      { name: 'tools', describeForget: () => Promise.reject(new Error('the shed is locked')) },
      { name: 'weather', describeForget: () => new Promise(() => {}) },
    ],
    ctx.bed,
  );

  timer.advance(5000);

  const plan = await reading;

  expect(plan).toStrictEqual({
    lines: [{ sentence: '1 packet stays.', items: [] }],
    unchecked: ['tools', 'weather'],
    call: ctx.plain,
  });
});

test('it takes the action from no module but the owner of the subject, when the owner names no maker', async () => {
  const ctx = setupTest();
  const whole = { operation: 'code.forget', input: { run: 'run-1' } } as const;
  const other = { operation: 'code.forget', input: { run: 'run-2' } } as const;

  const plan = await readForgetPlan(
    buildStubNixie({}).nixie,
    [
      { name: 'tools', describeForget: () => Promise.resolve({ lines: [], forget: other }) },
      {
        name: 'garden',
        subjects: { types: ['garden.bed'], name: () => Promise.resolve(null) },
        describeForget: () => Promise.resolve({ lines: [], forget: whole }),
      },
    ],
    ctx.bed,
  );

  expect(plan.call).toStrictEqual(whole);
});

test('it takes the action that a module gives for a subject no module owns', async () => {
  const ctx = setupTest();
  const whole = { operation: 'code.forget', input: { run: 'run-1' } } as const;

  const plan = await readForgetPlan(
    buildStubNixie({}).nixie,
    [
      ctx.buildModule('seeds', '1 packet stays.'),
      { name: 'tools', describeForget: () => Promise.resolve({ lines: [], forget: whole }) },
    ],
    ctx.bed,
  );

  expect(plan.call).toStrictEqual(whole);
});

test("it asks nixie for each module's read of the action", async () => {
  const stub = buildStubNixie({
    'kernel.result': {
      result: { kind: 'done', actionID: 'action-1', value: 'rake' },
      input: { kind: 'forgotten' },
    },
  });

  const plan = await readForgetPlan(
    stub.nixie,
    [
      {
        name: 'tools',
        describeForget: async (subject, read) => {
          const held = await read('kernel.result', { actionID: subject.id });

          return { lines: [{ sentence: `It ended ${held.result?.kind ?? 'never'}.`, items: [] }] };
        },
      },
    ],
    { type: 'kernel.action', id: 'action-1' },
  );

  expect({ lines: plan.lines, calls: stub.calls }).toStrictEqual({
    lines: [{ sentence: 'It ended done.', items: [] }],
    calls: [{ operation: 'kernel.result', input: { actionID: 'action-1' } }],
  });
});

test('it takes the action from the module that owns what the subject was made with', async () => {
  const ctx = setupTest();
  const whole = { operation: 'code.forget', input: { run: 'run-1' } } as const;
  const other = { operation: 'code.forget', input: { run: 'run-2' } } as const;

  const plan = await readForgetPlan(
    buildStubNixie({}).nixie,
    [
      { name: 'tools', describeForget: () => Promise.resolve({ lines: [], forget: other }) },
      {
        name: 'garden',
        subjects: { types: ['garden.bed'], name: () => Promise.resolve(null) },
        describeForget: () =>
          Promise.resolve({ lines: [], madeWith: { type: 'seeds.packet', id: 'packet-1' } }),
      },
      {
        name: 'seeds',
        subjects: { types: ['seeds.packet'], name: () => Promise.resolve(null) },
        describeForget: () => Promise.resolve({ lines: [], forget: whole }),
      },
    ],
    ctx.bed,
  );

  expect(plan.call).toStrictEqual(whole);
});
