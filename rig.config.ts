import { defineRig } from '@zgeoff/rig';

export default defineRig({
  // A lane with no memory of its own may take the whole host, and one failed assertion can: Bun 1.4
  // walks the whole page to print the diff of a DOM node. The whole unit lane peaks near 3.5 GB.
  lanes: {
    unit: { memory: '6G' },
    e2e: { memory: '6G' },
    browser: { memory: '6G' },
    docker: { memory: '6G' },

    // tests on a real impd; a test there boots a VM per sandbox
    imp: {
      limit: '60s',
      memory: '6G',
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

    // the job that ships nixie's backups, which the e2e tests run on a real restic
    'backup-job': {
      package: 'apps/backup-job',
      source: 'src/main.ts',
      build: 'bun run build',
      artifact: 'dist/main.js',
    },
  },
});
