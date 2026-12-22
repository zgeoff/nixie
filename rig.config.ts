import { defineRig } from '@zgeoff/rig';

export default defineRig({
  lanes: {
    // tests on a real impd, which a person runs by hand; a test there boots a VM per sandbox
    imp: { limit: '60s', start: 'scripts/test-utils/prepare-imp-lane.ts', testMemory: '1G' },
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
