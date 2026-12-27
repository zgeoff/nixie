import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_IMAGES } from '../constants.ts';
import { listedProfiles } from '../draw/constants.ts';
import { readProfiles } from '../draw/read-profiles.ts';
import type { ProfileDeps } from '../draw/read-profiles.ts';
import type { ImagesScope } from '../types.ts';

const profilesInput = z.strictObject({});

export function buildProfiles(
  deps: ProfileDeps,
): Operation<ImagesScope, z.infer<typeof profilesInput>, z.infer<typeof listedProfiles>> {
  return {
    description:
      "Lists the profiles you can draw with, with the default, connection, strengths, supported inputs and estimated prices in dollars. Use it to choose a model before drawing or after a refusal. For an edit, choose a profile with edit enabled and stay within maxReferences. Pass its profile to images_draw. A provider that isn't connected draws nothing until {{ owner.name }} connects it on the Images page.",
    input: profilesInput,
    output: listedProfiles,
    impact: () => READS_IMAGES,
    describe: () => ({ sentence: 'List the profiles that draw pictures', fields: [] }),
    apply: async (tx) => done([...(await readProfiles(tx, deps))]),
  };
}
