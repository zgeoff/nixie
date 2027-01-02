import { z } from 'zod';

// Far above what a picture costs, so a price typed without its point is refused.
const MOST_DOLLARS = 100;
const MOST_PROFILES = 20;

const dollars = z
  .number()
  .nonnegative('A price cannot be negative.')
  .max(MOST_DOLLARS)
  .nullable()
  .describe('What one picture of this size costs, in dollars, such as 0.04, or null when unknown.');

export const profileSchema = z.strictObject({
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
  dollars: z
    .strictObject({ '1024x1024': dollars, '1536x1024': dollars, '1024x1536': dollars })
    .optional(),
});

export const defaultProfileField = z.string().trim().min(1).max(64);
export const profilesField = buildProfilesField(profileSchema);

// The profiles as a change sends them, which name no price.
export const unpricedProfilesField = buildProfilesField(profileSchema.omit({ dollars: true }));

function buildProfilesField<Profile extends z.ZodObject>(profile: Profile) {
  return z
    .record(z.string().trim().min(1).max(64), profile)
    .refine((profiles) => Object.keys(profiles).length <= MOST_PROFILES, {
      error: `keep at most ${String(MOST_PROFILES)} profiles`,
    });
}
