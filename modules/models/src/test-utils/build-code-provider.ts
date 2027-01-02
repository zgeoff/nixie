import type { FeatureNetwork } from '@heynixie/kernel';
import { z } from 'zod';
import type { CodeSignIn, Provider } from '../types.ts';
import { buildTestProvider } from './build-test-provider.ts';
import type { TestProfile } from './build-test-provider.ts';

// The one place that the sign-in reaches, which a test answers for.
const LOGIN_ORIGIN = 'https://login.test';

const started = z.union([
  z.object({
    kind: z.literal('started'),
    address: z.string(),
    code: z.string(),
    handle: z.string(),
    everyMs: z.int(),
    lastsMs: z.int(),
  }),
  z.object({ kind: z.literal('off'), reason: z.string() }),
]);

const checked = z.union([
  z.object({ kind: z.literal('waiting') }),
  z.object({
    kind: z.literal('accepted'),
    token: z.string(),
    account: z.string(),
    identity: z.string().exactOptional(),
  }),
  z.object({ kind: z.literal('refused'), reason: z.string() }),
]);

// A provider that signs in with a code, and does what its login site answers as JSON.
export function buildCodeProvider(id: string): Provider<TestProfile> {
  const connect: CodeSignIn = {
    kind: 'code',
    sites: {
      origins: [`https://${id}.test`],
      methods: ['POST'],
      placement: { kind: 'header', header: 'authorization', scheme: 'bearer' },
    },
    renewal: {
      tokenURL: `${LOGIN_ORIGIN}/token`,
      origins: [LOGIN_ORIGIN],
      clientID: 'app-fern',
      format: 'json',
    },
    signInOrigin: LOGIN_ORIGIN,
    start: async (network, signal) => {
      const answer = await askLogin(network, '/start', signal);

      return started.parse(answer);
    },
    check: async (handle, network, signal) => {
      const answer = await askLogin(network, `/check/${handle}`, signal);

      return checked.parse(answer);
    },
  };

  return buildTestProvider({ id, connect });
}

async function askLogin(
  network: FeatureNetwork,
  path: string,
  signal: AbortSignal,
): Promise<unknown> {
  const response = await network.fetch(`${LOGIN_ORIGIN}${path}`, { method: 'POST', signal });

  return response.json();
}
