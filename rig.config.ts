import { defineRig } from '@zgeoff/rig';

export default defineRig({
  lanes: {
    // unit tests that spawn a process or install a scratch workspace; the Main run and the pull
    // request's checks run them beside the unit tests
    heavy: { suffix: '.heavy', limit: '60s', testMemory: '1G' },
  },
});
