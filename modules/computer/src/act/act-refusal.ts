import { z } from 'zod';

const KINDS = [
  'card-held',
  'disk-full',
  'failed',
  'files-changed',
  'holds-secret',
  'missing',
  'no-control',
  'no-download',
  'no-page',
  'not-text',
  'out-of-memory',
  'outside',
  'page-changed',
  'page-held',
  'password-field',
  'posts-elsewhere',
  'screen-changed',
  'site-denied',
  'tab-closed',
  'taken-over',
  'too-large',
  'too-many-tabs',
  'unknown-keys',
  'unreachable',
  'use-browser-open',
  'use-run',
] as const;

export type ActRefusalKind = (typeof KINDS)[number];

export const actRefusal = z.object({ kind: z.enum(KINDS), message: z.string() });

export type ActRefusal = z.infer<typeof actRefusal>;
