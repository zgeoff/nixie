import { defineRig } from '@zgeoff/rig';

export default defineRig({
  lanes: {
    // tests that need a process of their own to crash, stop on a signal, exit or start up, and the
    // journeys over a whole nixie
    heavy: { suffix: '.heavy', limit: '5s', testMemory: '1G' },
  },
});
