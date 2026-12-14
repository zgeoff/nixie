import { deploymentReference, storedReference } from '@heynixie/credentials';
import { hostFrameLimitBytes } from '@heynixie/wire/guest';
import { z } from 'zod';
import type { LoopProfile } from './loop-profile';
import { modelPricesSchema } from './model-prices-schema';

// The guest refuses a frame past its decoder's limit, and a request's frame holds the input's text
// and its JSON beside the base64 images; 16 MiB holds the text of a 1,000,000-token window.
const loopImageBytesLimit = hostFrameLimitBytes - 16 * 1024 * 1024;

const imagesSchema = z.strictObject({
  count: z.int().positive(),
  bytes: z
    .int()
    .positive()
    .max(loopImageBytesLimit, {
      message: `images.bytes is at most ${String(loopImageBytesLimit)}, so a request's frame fits the guest's limit`,
    }),
});

const chatgptBaseURL = 'https://chatgpt.com';

// The strict object refuses auth_header: the profile's api and plan_login decide the header.
export const loopProfileSchema = z
  .strictObject({
    harness: z
      .never({ error: 'remove harness from the profile and set api and context_window' })
      .optional(),
    auth_header: z
      .never({
        error: 'remove auth_header. The API, provider pin and plan login select the header',
      })
      .optional(),
    context_tokens: z.never({ error: 'replace context_tokens with context_window' }).optional(),
    outside_claude: z
      .never({ error: 'remove outside_claude and select the provider API with api' })
      .optional(),
    api: z.enum(['anthropic-messages', 'openai-responses']),
    base_url: z.url({ protocol: /^https?$/u }).superRefine((baseURL, ctx) => {
      const problem = pickBaseURLProblem(baseURL);

      if (problem !== null) {
        ctx.addIssue({ code: 'custom', message: problem });
      }
    }),
    credential: z.union([deploymentReference, storedReference]),
    model: z.string().min(1),
    effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']),
    context_window: z.int().positive(),
    prices: modelPricesSchema.optional(),
    provider_pin: z.string().trim().min(1).exactOptional(),

    // the most one request carries
    images: imagesSchema.default({ count: 100, bytes: 25_165_824 }),
    cache_ttl: z.enum(['5m', '1h']).default('5m'),

    // true when the credential is a plan login
    plan_login: z.boolean().default(false),

    // The deployment loader strips unknown keys. Dropping this one would switch to API billing.
    chatgpt_login: z.never({ error: 'replace chatgpt_login with plan_login' }).optional(),

    // false for a model that cannot load a tool inside a conversation
    tool_search: z.boolean().optional(),
  })
  .superRefine((input, ctx) => {
    if (
      input.provider_pin !== undefined &&
      (input.plan_login || input.api !== 'anthropic-messages')
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['provider_pin'],
        message: 'use provider_pin only with an API key on anthropic-messages',
      });
    }

    if (input.provider_pin !== undefined && input.tool_search === true) {
      ctx.addIssue({
        code: 'custom',
        path: ['tool_search'],
        message: 'set tool_search to false for a pinned endpoint',
      });
    }

    if (input.plan_login && input.api === 'openai-responses' && !isChatGPTBaseURL(input.base_url)) {
      ctx.addIssue({
        code: 'custom',
        path: ['base_url'],
        message: `a profile with plan_login on openai-responses sets base_url to ${chatgptBaseURL}`,
      });
    }
  })
  .transform((input): Omit<LoopProfile, 'id'> => ({
    api: input.api,
    baseURL: input.base_url,
    credential: input.credential,
    model: input.model,
    effort: input.effort,
    contextWindow: input.context_window,
    ...(input.provider_pin === undefined ? {} : { providerPin: input.provider_pin }),
    prices: input.prices ?? null,
    images: input.images,
    cacheTTL: input.cache_ttl,
    planLogin: input.plan_login,
    toolSearch: input.tool_search ?? input.provider_pin === undefined,
  }));

// The base path becomes the broker's path globs, where a `*` matches any segment, and the guest
// frame carries the whole URL, so a credential in it would reach the sandbox. Each message names
// the key and never the value.
function pickBaseURLProblem(baseURL: string): string | null {
  // zod runs this check after its own URL error too, and that error already names the key
  const url = URL.parse(baseURL);

  if (url === null) {
    return null;
  }

  if (url.username !== '' || url.password !== '') {
    return 'base_url holds a user name or password: name the credential in credential instead';
  }

  if (baseURL.includes('?')) {
    return 'base_url holds a query: a loop profile takes an origin and a path only';
  }

  if (baseURL.includes('#')) {
    return 'base_url holds a fragment: a loop profile takes an origin and a path only';
  }

  if (baseURL.includes('*')) {
    return 'base_url holds a *, which the broker reads as a wildcard in its path';
  }

  return null;
}

// the sandbox's path starts after the origin, so the broker's grant on this host covers it
function isChatGPTBaseURL(baseURL: string): boolean {
  return baseURL === chatgptBaseURL || baseURL === `${chatgptBaseURL}/`;
}
