import { z } from 'zod';
import { EFFORTS, LEAST_MODEL_WINDOW, MOST_PICTURE_BYTES } from '../constants.ts';

const dollars = z.number().nonnegative();

const rates = {
  input: dollars.describe('Dollars for a million tokens of input, such as 1.5.'),
  output: dollars.describe('Dollars for a million tokens of output, such as 6.'),
  cachedInput: dollars
    .exactOptional()
    .describe('For input read from the prompt cache. The input rate when left out.'),
  cacheWrite: dollars
    .exactOptional()
    .describe('For input kept in the prompt cache for minutes. The input rate when left out.'),
  cacheWrite1h: dollars
    .exactOptional()
    .describe('For input kept in the prompt cache for an hour. The input rate when left out.'),
};

const longPrompt = z.strictObject({
  ...rates,
  overTokens: z.int().positive().describe('The longest prompt that takes the usual rates.'),
});

const prices = z.strictObject({
  ...rates,
  longPrompt: longPrompt
    .exactOptional()
    .describe('The rates of a whole request once its prompt is longer.'),
});

const pictures = z.strictObject({
  count: z.int().positive().describe('The most pictures in one request.'),
  bytes: z.int().positive().max(MOST_PICTURE_BYTES).describe('Their size together.'),
});

// What the user types of one model. It holds no address and no key, which the provider sets.
export const addedModelSchema = z.strictObject({
  contextWindow: z
    .int()
    .min(LEAST_MODEL_WINDOW)
    .describe('The tokens that the model can hold, such as 256000.'),
  efforts: z
    .array(z.enum(EFFORTS))
    .min(1)
    .refine((efforts) => new Set(efforts).size === efforts.length, 'name each effort once')
    .describe('The efforts that the model takes, the usual one first.'),
  prices: prices
    .exactOptional()
    .describe("What the model costs. With none, a dollar limit can't hold it."),
  pictures: pictures
    .nullable()
    .exactOptional()
    .describe('What it takes of pictures, or null when it sees none.'),
  canLoadTools: z
    .boolean()
    .exactOptional()
    .describe("false for a model that can't load a tool in mid-conversation."),
});
