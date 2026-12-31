import { totalmem } from 'node:os';
import { defineRig } from '@zgeoff/rig';

const isCI = process.env['CI'] !== undefined;

// One failed assertion can take the whole host: Bun 1.4 walks the page to print the diff of a DOM
// node. A host runs several commands at once, and CI runs whole lanes.
const memory = isCI ? '6G' : '2G';

// rig reads this once it has read this file. As many workers as a CI runner has cores make each test
// slower and the whole run faster. A host runs other commands beside the tests, so it gets fewer. On
// a host under 4 GB, rig picks one worker.
if (totalmem() >= 4 * 1024 ** 3) {
  process.env['TEST_WORKERS'] ??= isCI ? '4' : '2';
}

export default defineRig({
  lanes: {
    // A unit test may start a whole nixie in its own process. Such tests grew their process by 104 to
    // 210 MiB on CI, and twice the 100M default failed one by chance. Measured locally, that test's
    // heap after a full collection grew under 35 MiB.
    unit: { memory, testMemory: '150M' },
    e2e: { memory },
    browser: { memory },
    docker: { memory },

    // tests on a real impd; a test there boots a VM per sandbox
    imp: {
      limit: '60s',
      memory,
      start: 'scripts/test-utils/prepare-imp-lane.ts',
      testMemory: '1G',
    },
  },
  programs: {
    // the nixie command with its fault points, which the e2e tests kill and start again
    nixie: {
      package: 'apps/nixie',
      source: 'src/test-utils/recover/run-fault-nixie.ts',
      build: 'bun src/test-utils/recover/write-fault-build.ts',
      artifact: 'dist/fault-build/run-fault-nixie.js',
    },
  },
});
