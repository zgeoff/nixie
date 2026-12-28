import { z } from 'zod';

const NAME_ISSUE = 'name the provider and the model';
const name = z.string({ error: NAME_ISSUE }).min(1, { error: NAME_ISSUE });

export const modelSettingSchema = z.object(
  {
    provider: name,
    model: name,
    effort: name.optional(),
    cacheFor: z
      .enum(['minutes', 'hour'], { error: 'set cacheFor to minutes or hour, or leave it out' })
      .optional(),
    upstream: name.optional(),
  },
  { error: 'set model to an object with a provider and a model' },
);
