import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { IMAGE_LIMITS, IMAGE_SIZES, IMAGE_SUBJECT_TYPE } from '../constants.ts';
import { forgottenImage, noImage, promptField } from '../operations/constants.ts';
import { profileSchema } from '../settings/constants.ts';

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

export const imageModel = z.object({
  model: z.string(),
  name: z.string(),
  description: z.string(),
  generate: z.boolean(),
  edit: z.boolean(),
  maxReferences: z.number(),
  dollars: profileSchema.shape.dollars,
  extraReference: z.number().optional(),
});

const listedProfile = z.object({
  profile: z.string(),
  provider: z.string(),
  ...imageModel.shape,
  isConnected: z.boolean(),
  isDefault: z.boolean(),
});

export const listedProfiles = z.array(listedProfile);

export type ListedProfile = z.infer<typeof listedProfile>;

// A failed draw keeps the original short list. Prices and capabilities belong to the profile query.
export const alternatives = z.array(
  listedProfile.pick({ profile: true, model: true, isConnected: true, isDefault: true }),
);

export const drawRefusal = z.discriminatedUnion('kind', [
  noImage,
  forgottenImage,

  // The profile isn't one, its provider has no key, or it draws from words alone.
  z.object({
    kind: z.enum(['no-profile', 'not-connected', 'takes-no-picture']),
    profile: z.string(),
    profiles: alternatives,
  }),

  z.object({
    kind: z.literal('unsupported-input'),
    profile: z.string(),
    reason: z.string(),
    profiles: alternatives,
  }),

  // The provider said no, in its own words.
  z.object({
    kind: z.literal('provider-refused'),
    said: field.outsideText(),
    profiles: alternatives,
  }),

  // The provider may charge for it, and nixie has no picture.
  z.object({ kind: z.literal('failed'), said: field.outsideText(), profiles: alternatives }),
]);

export type DrawRefusal = z.infer<typeof drawRefusal>;
