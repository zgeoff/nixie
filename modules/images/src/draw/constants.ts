import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { IMAGE_LIMITS, IMAGE_SIZES, IMAGE_SUBJECT_TYPE } from '../constants.ts';
import { forgottenImage, noImage, promptField } from '../operations/constants.ts';

// Far above what a picture costs, so a listed price with its point lost is refused.
const MOST_DOLLARS = 100;

const dollars = z
  .number()
  .nonnegative('A price cannot be negative.')
  .max(MOST_DOLLARS)
  .nullable()
  .describe('What one picture of this size costs, in dollars, such as 0.04, or null when unknown.');

const ratio = z.string().regex(/^[1-9]\d?(?:\.\d)?:[1-9]\d?(?:\.\d)?$/u);
const imageID = field.id(IMAGE_SUBJECT_TYPE);

export const drawInput = z.strictObject({
  prompt: promptField,
  aspectRatio: ratio
    .optional()
    .describe(
      "A shape from the profile's aspectRatios, such as 16:9. Leave it out for a square or the nearest shape to the source. Use this instead of size.",
    ),
  resolution: z
    .string()
    .max(12)
    .optional()
    .describe(
      "A resolution from the profile's resolutions, such as 2K. Leave it out for the usual resolution.",
    ),
  size: z
    .enum(IMAGE_SIZES)
    .optional()
    .describe(
      'A standard size for a new picture. Leave it out for edits or when specifying aspectRatio or resolution.',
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
  maxReferences: z.int().nonnegative(),
  dollars: z.strictObject({ '1024x1024': dollars, '1536x1024': dollars, '1024x1536': dollars }),
  includedReferences: z.int().nonnegative().optional(),
  extraReference: z.number().nonnegative().max(100).optional(),
  aspectRatios: z.array(ratio).max(50).optional(),
  resolutions: z
    .record(z.string().regex(/^\d(?:\.\d)?K$/u), z.number().nonnegative().max(100).nullable())
    .optional(),
  promptLimit: z.int().positive().optional(),
  canvas: z.boolean().optional(),
});

const listedProfile = z.object({
  connectionID: z.string().optional(),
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

const drawingProblem = z.object({ kind: z.string(), message: z.string() });

export const drawRefusal = z.discriminatedUnion('kind', [
  noImage,
  forgottenImage,

  // The profile isn't one, its provider has no key, or it draws from words alone.
  z.object({
    kind: z.enum(['no-profile', 'takes-no-picture']),
    profile: z.string(),
    profiles: alternatives,
  }),

  z.object({
    kind: z.literal('not-connected'),
    unavailable: drawingProblem.optional(),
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
