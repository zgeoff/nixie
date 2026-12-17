import { defineRig } from '@zgeoff/rig';

export default defineRig({
  lanes: {
    // tests that spawn a process, install a scratch workspace or hold a second store connection
    heavy: { suffix: '.heavy', limit: '60s', testMemory: '1G' },
  },
});
