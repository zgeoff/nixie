import { z } from 'zod';
import { pageView } from '../page/page-view.ts';

const KINDS = [
  'address',
  'card-held',
  'failed',
  'files-changed',
  'holds-secret',
  'missing',
  'no-control',
  'no-download',
  'no-page',
  'not-text',
  'outside',
  'page-changed',
  'page-held',
  'posts-elsewhere',
  'screen-changed',
  'site-denied',
  'tab-closed',
  'taken-over',
  'takes-password',
  'too-large',
  'too-many-tabs',
  'unknown-keys',
  'unreachable',
  'use-browser-open',
  'use-run',
] as const;

export type ActRefusalKind = (typeof KINDS)[number];

export const actRefusal = z.object({
  kind: z.enum(KINDS),
  message: z.string(),

  // The page as it now is, to decide the next act on.
  view: pageView.optional(),
});

export type ActRefusal = z.infer<typeof actRefusal>;
