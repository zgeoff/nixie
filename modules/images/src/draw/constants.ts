import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { IMAGE_LIMITS, IMAGE_SIZES, IMAGE_SUBJECT_TYPE } from '../constants.ts';
import { forgottenImage, noImage, promptField } from '../operations/constants.ts';

const imageID = field.id(IMAGE_SUBJECT_TYPE);

export const drawInput = z.strictObject({
  prompt: promptField,
  size: z
    .enum(IMAGE_SIZES)
    .optional()
    .describe(
      "The new picture's size in pixels. Leave it out for 1024x1024, and always with fromImageID, because an edit takes the size nearest its source's.",
    ),
  fromImageID: imageID
    .optional()
    .describe(
      'The picture to change, such as img_4d2s, from any conversation. Leave it out to draw a new one.',
    ),
  profile: z
    .string()
    .min(1)
    .optional()
    .describe('A profile that images_profiles lists. Leave it out for the default.'),
  referenceImageIDs: z
    .array(imageID)
    .max(IMAGE_LIMITS.references)
    .optional()
    .describe(
      'Up to 4 pictures that the provider sees beside the prompt, so a person or a thing looks the same across pictures. Leave it out for none.',
    ),
});

export type DrawInput = z.infer<typeof drawInput>;

const listedProfile = z.object({
  profile: z.string(),
  model: z.string(),
  isConnected: z.boolean(),
  isDefault: z.boolean(),
});

export const listedProfiles = z.array(listedProfile);

export type ListedProfile = z.infer<typeof listedProfile>;

export const drawRefusal = z.discriminatedUnion('kind', [
  noImage,
  forgottenImage,

  // The profile isn't one, its provider has no key, or it draws from words alone.
  z.object({
    kind: z.enum(['no-profile', 'not-connected', 'takes-no-picture']),
    profile: z.string(),
    profiles: listedProfiles,
  }),
  z.object({
    kind: z.literal('no-room'),
    period: z.enum(['day', 'week', 'month']),
    resetsOn: z.string().nullable(),
  }),

  // The provider said no, in its own words.
  z.object({
    kind: z.literal('provider-refused'),
    said: field.outsideText(),
    profiles: listedProfiles,
  }),

  // The provider may charge for it, and nixie has no picture.
  z.object({ kind: z.literal('failed'), said: field.outsideText(), profiles: listedProfiles }),
]);

export type DrawRefusal = z.infer<typeof drawRefusal>;
