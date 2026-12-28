import { expect, test } from 'bun:test';
import { pickVersionRefusal } from './pick-version-refusal.ts';

test.each([
  [{ generation: undefined }, 'generation unknown, observed 4'],
  [{ observedGeneration: undefined }, 'generation 4, observed unknown'],
  [{ observedGeneration: 3 }, 'generation 4, observed 3'],
  [{ currentRevision: 'blue' }, 'StatefulSet revision blue, update revision green'],
  [{ currentRevision: undefined }, 'StatefulSet revision unknown, update revision green'],
  [{ updateRevision: undefined }, 'StatefulSet revision green, update revision unknown'],
  [
    { currentRevision: undefined, updateRevision: undefined, podRevision: undefined },
    'StatefulSet revision unknown, update revision unknown',
  ],
  [
    { currentRevision: '', updateRevision: '', podRevision: '' },
    'StatefulSet revision , update revision ',
  ],
  [{ podRevision: 'blue' }, 'pod revision blue, update revision green'],
  [{ podRevision: undefined }, 'pod revision unknown, update revision green'],
] as const)('it refuses an unfinished rollout with %s (%s)', (changes, reason) => {
  const result = pickVersionRefusal({
    podImage: 'example.test/nixie:2.4.0',
    templateImage: 'example.test/nixie:2.4.0',
    isReady: true,
    expected: undefined,
    generation: 4,
    observedGeneration: 4,
    currentRevision: 'green',
    updateRevision: 'green',
    podRevision: 'green',
    ...changes,
  });

  expect(result).toStrictEqual({
    kind: 'refused',
    message: `nixie's pod runs 2.4.0, but the rollout has not finished: ${reason}`,
  });
});

test.each([
  [
    'reads the version of a ready pod on the template image',
    {},
    { kind: 'served', version: '0.73.0' },
  ],
  [
    'accepts the version the deploy expects',
    { expected: '0.73.0' },
    { kind: 'served', version: '0.73.0' },
  ],
  [
    'refuses a pod on another version than the deploy expects',
    { expected: '0.74.0' },
    { kind: 'refused', message: "nixie's pod runs 0.73.0, and the deploy expects 0.74.0" },
  ],
  [
    'refuses a pod that the rollout has not replaced yet',
    {
      podImage:
        'ghcr.io/zgeoff/nixie:0.72.0@sha256:0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c',
    },
    {
      kind: 'refused',
      message:
        "nixie's pod runs 0.72.0, and its StatefulSet asks for 0.73.0: the rollout has not finished",
    },
  ],
  [
    'refuses a pod that is not ready',
    { isReady: false },
    { kind: 'refused', message: "nixie's pod runs 0.73.0, and is not ready" },
  ],
  [
    'refuses an image with no version tag',
    { podImage: 'ghcr.io/zgeoff/nixie:latest', templateImage: 'ghcr.io/zgeoff/nixie:latest' },
    {
      kind: 'refused',
      message: "nixie's pod runs ghcr.io/zgeoff/nixie:latest, which names no version",
    },
  ],
] as const)('it %s', (_description, changes, expected) => {
  const image =
    'ghcr.io/zgeoff/nixie:0.73.0@sha256:5f2a9c4e7b1d3f6a8c0e2b4d6f8a1c3e5b7d9f0a2c4e6b8d0f1a3c5e7b9d1f3a';

  const result = pickVersionRefusal({
    podImage: image,
    templateImage: image,
    isReady: true,
    expected: undefined,
    generation: 4,
    observedGeneration: 4,
    currentRevision: 'green',
    updateRevision: 'green',
    podRevision: 'green',
    ...changes,
  });

  expect(result).toStrictEqual(expected);
});
