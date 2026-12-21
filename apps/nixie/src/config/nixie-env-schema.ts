import { z } from 'zod';
import { isTimeZone } from '../start/is-time-zone.ts';
import { INVALID_SETTING } from './constants.ts';
import { parseDuration } from './parse-duration.ts';

// An empty value means unset, as in v1.
const text = z
  .string()
  .optional()
  .transform((value) => (value === '' ? undefined : value));

// Number() reads spaces, hex and exponents too, so ' 80 ', 0x50 and 8e1 each read as 80.
const wholeNumber = z.string().transform(Number).pipe(z.number().refine(Number.isSafeInteger));
const zone = z.string().refine(isTimeZone);

const duration = z.string().transform((value, ctx) => {
  const durationMs = parseDuration(value);

  if (durationMs === null) {
    ctx.issues.push({ code: 'custom', input: value, message: 'not a duration' });

    return z.NEVER;
  }

  return durationMs;
});

const port = wholeNumber.pipe(z.number().min(0).max(65_535));
const contextWindow = wholeNumber.pipe(z.number().positive());

// Every setting nixie install, start, enrol-code and check-encoder read, parsed once. The parse
// reads only these names, so the rest of the process environment never reaches it.
export const nixieEnvSchema = z.strictObject({
  NIXIE_DATA_PATH: text,
  NIXIE_ROOT_KEY_PATH: text,
  NIXIE_OWNER_ZONE: checked(zone),
  NIXIE_OWNER_NAME: text,
  NIXIE_WAKE_AFTER: checked(duration),
  NIXIE_OWNER_TOKEN_PATH: text,
  NIXIE_DEFINITIONS_DIR: text,
  NIXIE_PORT: checked(port),
  NIXIE_WEB_DIR: text,
  NIXIE_ENCODER_DIR: text,
  NIXIE_FILES_DIR: text,
  NIXIE_MODEL_API: text,
  NIXIE_MODEL: text,
  NIXIE_MODEL_BASE_URL: text,
  NIXIE_MODEL_EFFORT: text,
  NIXIE_MODEL_CREDENTIAL: text,
  NIXIE_MODEL_KEY_PATH: text,
  NIXIE_MODEL_CONTEXT_WINDOW: checked(contextWindow),
  NIXIE_IMPD_URL: text,
  NIXIE_IMPD_TOKEN_PATH: text,
  NIXIE_MODEL_IMAGE: text,
  NIXIE_CODE_IMAGE: text,
  NIXIE_HOST_ADDRESSES: text,
  NIXIE_EGRESS_DENY: text,
});

function checked<T>(schema: z.ZodType<T, string>) {
  return text.pipe(
    z.union([
      z.undefined(),
      schema,
      z.string().transform((): typeof INVALID_SETTING => INVALID_SETTING),
    ]),
  );
}
