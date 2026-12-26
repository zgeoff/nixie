import type { StoryPart } from './types.ts';

// A key pasted, replaced and taken away, and another model at another price.
export const RECORDINGS_STORY: StoryPart = {
  feature: 'recordings',
  write: async (nixie) => {
    await nixie.act('recordings.connect', { key: 'pear-pear-pear-pear' });
    await nixie.act('recordings.disconnect', {});
    await nixie.act('recordings.connect', { key: 'plum-plum-plum-plum' });
    await nixie.act('recordings.connect', { key: 'fig-fig-fig-fig' });
    await nixie.act('recordings.change', { model: 'orchard-ear-2', dollarsPerQuestion: 0.02 });
  },
  reads: [{ operation: 'recordings.read', input: {} }],
};
