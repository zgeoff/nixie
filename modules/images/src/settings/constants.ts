import { z } from 'zod';

const MOST_PROFILES = 20;

const profileSchema = z.strictObject({
  connectionID: z
    .string()
    .min(1)
    .optional()
    .describe(
      'The account from models_read permitted to draw pictures. Leave out for an unbound profile.',
    ),
  provider: z
    .string()
    .min(1)
    .max(64)
    .describe("The provider's ID, as images.read-settings gives it."),
  model: z.string().trim().min(1).max(200).describe("The model's name, as the provider spells it."),
  editReferences: z
    .number()
    .int()
    .min(0)
    .max(4)
    .optional()
    .describe(
      "For an unlisted editor, how many references it takes beside the source. Leave out for the provider's usual inputs.",
    ),
});

export const defaultProfileField = z.string().trim().min(1).max(64);

export const profilesField = z
  .record(z.string().trim().min(1).max(64), profileSchema)
  .refine((profiles) => Object.keys(profiles).length <= MOST_PROFILES, {
    error: `keep at most ${String(MOST_PROFILES)} profiles`,
  });
