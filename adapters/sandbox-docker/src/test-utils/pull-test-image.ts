import { requireImage } from '../docker/require-image.ts';
import { runDocker } from '../docker/run-docker.ts';
import { TEST_IMAGE } from './constants.ts';

// CI runs this before the Docker tests, so neither a cold pull nor the runner's first container
// start counts against the first test's limit.
const pullStartMs = performance.now();

await requireImage('docker', TEST_IMAGE);

const runStartMs = performance.now();

const started = await runDocker('docker', ['run', '--rm', '--network', 'none', TEST_IMAGE, 'true']);

if (started.code !== 0) {
  throw new Error(`the test image ${TEST_IMAGE} did not start: ${started.stderr.trim()}`);
}

const doneMs = performance.now();

console.log(
  `pulled ${TEST_IMAGE} in ${String(Math.round(runStartMs - pullStartMs))} ms, and started its first container in ${String(Math.round(doneMs - runStartMs))} ms`,
);
