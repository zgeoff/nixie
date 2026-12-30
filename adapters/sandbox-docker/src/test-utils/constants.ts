// Bun's slim image at the digest the nixie image pins, which the guest tests run in. Google's public
// cache of Docker Hub serves the same digest, which CI runners can pull when Docker Hub answers 429.
export const TEST_IMAGE =
  'mirror.gcr.io/oven/bun@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d';

// The waits before each later pull of the test image in CI, about a minute in all.
export const PULL_WAITS_MS: readonly number[] = [5000, 15_000, 45_000];
