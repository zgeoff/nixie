import { defineRig } from '@zgeoff/rig';

export default defineRig({
  lanes: {
    // tests that need a process of their own to crash, stop on a signal, exit or start up, and the
    // journeys over a whole nixie
    heavy: { suffix: '.heavy', limit: '5s', testMemory: '1G' },

    // tests on a real impd, which a person runs by hand; a test there boots a VM per sandbox
    imp: { limit: '60s', start: 'scripts/test-utils/prepare-imp-lane.ts', testMemory: '1G' },
  },
});
