import { defineRig } from '@zgeoff/rig';

export default defineRig({
  lanes: {
    // tests that start the live SDK turn or pack tarballs
    heavy: { suffix: '.heavy', limit: '60s', testMemory: '1G' },
    unit: { testMemory: '150M' },
  },
});
