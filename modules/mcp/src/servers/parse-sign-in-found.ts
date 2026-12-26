import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { MCP_KINDS } from '../constants.ts';
import { signInSiteSchema } from '../schema/sign-in-site-schema.ts';
import type { SignInSite } from '../types.ts';

const foundSchema = z.object({ site: signInSiteSchema });

export function parseSignInFound(payload: unknown): SignInSite {
  return parseStored(MCP_KINDS.signInFound, foundSchema, payload).site;
}
