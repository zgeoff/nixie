import { z } from 'zod';

const skillsSchema = z.array(
  z.strictObject({
    name: z.string(),
    oldVersion: z.string().nullable(),
    newVersion: z.string().nullable(),
  }),
);

export const skillReloadOutput = z.strictObject({
  skills: skillsSchema,
});
