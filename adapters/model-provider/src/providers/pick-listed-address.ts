import { createAnthropicKey } from './create-anthropic-key.ts';
import { createClaudePlan } from './create-claude-plan.ts';
import { createOpenRouter } from './create-open-router.ts';
import { createOpenaiKey } from './create-openai-key.ts';

interface AskedModel {
  readonly api: string;
  readonly model: string;

  // the kind of credential, or undefined for an API key
  readonly credential: string | undefined;
}

const PROVIDERS = [createClaudePlan(), createAnthropicKey(), createOpenaiKey(), createOpenRouter()];

// The address of the provider that lists a model, for settings that give none, or null when no
// provider lists it for that API and credential. No two that take an API key list the same model.
export function pickListedAddress(asked: AskedModel): string | null {
  const credential = asked.credential ?? 'api_key';

  for (const provider of PROVIDERS) {
    if (provider.models.some((model) => model.id === asked.model)) {
      const profile = provider.buildProfile({
        provider: provider.id,
        model: asked.model,
        effort: 'medium',
      });

      // OpenRouter takes an API key, and either API may be named beside its address.
      const isMatch =
        profile.credential.kind === 'openrouter_key'
          ? credential === 'api_key'
          : profile.credential.kind === credential && profile.api === asked.api;

      if (isMatch) {
        return profile.baseURL;
      }
    }
  }

  return null;
}
