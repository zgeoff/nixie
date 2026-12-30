import { runDocker } from '../docker/run-docker.ts';
import { PULL_WAITS_MS, TEST_IMAGE } from './constants.ts';
import { runTestImagePull } from './run-test-image-pull.ts';

// CI runs this before the Docker tests, so neither a cold pull nor the runner's first container
// start counts against the first test's limit.
const pullStartMs = performance.now();

await runTestImagePull('docker', TEST_IMAGE, PULL_WAITS_MS, Bun.sleep);

const runStartMs = performance.now();

const started = await runDocker('docker', ['run', '--rm', '--network', 'none', TEST_IMAGE, 'true']);

if (started.code !== 0) {
  throw new Error(`the test image ${TEST_IMAGE} did not start: ${started.stderr.trim()}`);
}

const doneMs = performance.now();

console.log(
  `pulled ${TEST_IMAGE} in ${String(Math.round(runStartMs - pullStartMs))} ms, and started its first container in ${String(Math.round(doneMs - runStartMs))} ms`,
);
