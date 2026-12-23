import type { Api, CredentialStore, Model, Transport } from '@earendil-works/pi-ai';
import { InMemoryCredentialStore } from '@earendil-works/pi-ai';
import { registerBunOAuthFlows } from '@earendil-works/pi-ai/bun-oauth';
import type { Provider } from '@earendil-works/pi-ai/models';
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex';
import { openrouterProvider } from '@earendil-works/pi-ai/providers/openrouter';
import { match } from 'ts-pattern';
import { CREDENTIAL_STAND_IN } from '../constants.ts';
import type { ProviderProfile, SendRequest } from '../types.ts';
import { buildOpenRouterRequest } from './build-openrouter-request.ts';
import { buildPlanRequest } from './build-plan-request.ts';
import { buildPlanToken } from './build-plan-token.ts';
import type { PlanLogin } from './build-plan-token.ts';
import { defineAnthropicModel } from './define-anthropic-model.ts';

// The package reads a plan token through a login module that it imports by a path it builds at run
// time, which no bundle holds. Registering the flows puts them in the bundle.
registerBunOAuthFlows();

// What sets one route apart: its provider, how its stand-in reaches the package, how it defines the
// model, and how it sends each HTTP request.
export interface PackageRoute {
  readonly provider: Provider;
  readonly defineModel: (listed: Model<Api>, baseURL: string) => Model<Api>;
  readonly send: SendRequest;
  readonly apiKey?: string;
  readonly credentials?: CredentialStore;
  readonly transport?: Transport;
}

// One route for each pair of an API and a credential kind. Every route sends only the stand-in.
export function createRoute(profile: ProviderProfile, send: SendRequest): Promise<PackageRoute> {
  return (
    match([profile.api, profile.credential] as const)
      .returnType<Promise<PackageRoute>>()
      .with(['anthropic-messages', { kind: 'api_key' }], () =>
        Promise.resolve({
          provider: anthropicProvider(),
          defineModel: defineAnthropicModel,
          send,
          apiKey: CREDENTIAL_STAND_IN,
        }),
      )

      // The package reads a key with this prefix as a Claude plan token, and sends the plan's request
      // shape with the key in a bearer header.
      .with(['anthropic-messages', { kind: 'claude_plan' }], () =>
        Promise.resolve({
          provider: anthropicProvider(),
          defineModel: defineAnthropicModel,
          send,
          apiKey: `sk-ant-oat-${CREDENTIAL_STAND_IN}`,
        }),
      )

      // The package lists most of OpenRouter's models for another API, and its Messages API takes each.
      .with(['anthropic-messages', { kind: 'openrouter_key' }], ([, credential]) =>
        Promise.resolve({
          provider: openrouterProvider(),
          defineModel: (listed, baseURL) => ({
            ...defineAnthropicModel(listed, baseURL),
            api: 'anthropic-messages',
          }),
          send: (url, init) => send(url, buildOpenRouterRequest(init, credential.upstream)),
          apiKey: CREDENTIAL_STAND_IN,
        }),
      )
      .with(['openai-responses', { kind: 'api_key' }], () =>
        Promise.resolve({
          provider: openaiProvider(),
          defineModel: defineOpenAIModel,
          send,
          apiKey: CREDENTIAL_STAND_IN,
        }),
      )
      .with(['openai-responses', { kind: 'chatgpt_plan' }], ([, login]) =>
        createChatGPTRoute(profile.baseURL, login, send),
      )
      .otherwise(([api, credential]) =>
        Promise.reject(
          new Error(`no route sends a ${credential.kind} credential to the ${api} API`),
        ),
      )
  );
}

function defineOpenAIModel(listed: Model<Api>, baseURL: string): Model<Api> {
  return { ...listed, baseUrl: baseURL };
}

// A credential store that holds the stand-in token, which never expires so the package never
// refreshes it, and a send that delivers each request the way the model gateway's plan route takes
// it. The package sets no service tier unless asked, and sends store: false.
async function createChatGPTRoute(
  baseURL: string,
  login: PlanLogin,
  send: SendRequest,
): Promise<PackageRoute> {
  const credentials = new InMemoryCredentialStore();

  await credentials.modify('openai-codex', () =>
    Promise.resolve({
      type: 'oauth',
      access: buildPlanToken(login),
      refresh: '',
      expires: Number.MAX_SAFE_INTEGER,
    }),
  );

  return {
    provider: openaiCodexProvider(),
    defineModel: defineOpenAIModel,
    send: (_url, init) => {
      const plan = buildPlanRequest(baseURL, init);

      return send(plan.url, plan.init);
    },
    credentials,
    transport: 'sse',
  };
}
