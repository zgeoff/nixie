import type { Api, Model } from '@earendil-works/pi-ai';
import { InMemoryCredentialStore } from '@earendil-works/pi-ai';
import { registerBunOAuthFlows } from '@earendil-works/pi-ai/bun-oauth';
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex';
import type { LoopTurnProfile } from '@heynixie/wire/loop';
import { buildPlanToken } from '../credentials/build-plan-token';
import type { ModelAdapter } from '../types';
import { buildPlanRequest } from './build-plan-request';
import { requestThroughPackage } from './request-through-package';

// The package reads a plan token through a login module that it imports by a path it builds at run
// time, which no bundle holds. Registering the flows puts them in the bundle, so the guest's single
// file can read the token.
registerBunOAuthFlows();

// A ChatGPT plan login: a credential store that holds the stand-in token, which never expires so the
// package never refreshes it, and a fetch that sends each request the way the gateway's plan route
// takes it. The package sets no service tier unless asked, and sends store: false.
export const chatgptPlanAdapter: ModelAdapter = {
  request: async (input, profile, signal, output) => {
    const credentials = new InMemoryCredentialStore();

    await credentials.modify('openai-codex', () =>
      Promise.resolve({
        type: 'oauth',
        access: buildPlanToken(readPlanLogin(profile)),
        refresh: '',
        expires: Number.MAX_SAFE_INTEGER,
      }),
    );

    return requestThroughPackage(
      {
        provider: openaiCodexProvider(),
        outputAPI: 'openai-responses',
        defineModel: defineCodexModel,
        send: (_url, init) => {
          const plan = buildPlanRequest(profile.baseURL, init);

          return fetch(plan.url, plan.init);
        },
        credentials,
        transport: 'sse',
      },
      { input, profile, signal, ...(output === undefined ? {} : { output }) },
    );
  },
};

function readPlanLogin(profile: LoopTurnProfile): { accountID: string; planType: string } {
  if (profile.credential.kind !== 'chatgpt_plan') {
    throw new Error(`the ChatGPT plan adapter got a ${profile.credential.kind} credential`);
  }

  return { accountID: profile.credential.accountID, planType: profile.credential.planType };
}

function defineCodexModel(listed: Model<Api>, baseURL: string): Model<Api> {
  return { ...listed, baseUrl: baseURL };
}
