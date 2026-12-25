import { z } from 'zod';
import { BACKGROUND_NAMES } from './constants.ts';

// A colour by its name, or as #rrggbb.
export const background = z.union([
  z.enum(BACKGROUND_NAMES),
  z.string().regex(/^#[0-9a-fA-F]{6}$/u),
]);
