import type { ModelEvent, ProviderAPI, ProviderProfile } from '../types.ts';

const PROVIDERS: Readonly<Record<ProviderAPI, string>> = {
  'anthropic-messages': 'anthropic',
  'openai-responses': 'openai',
};

// A failure that reported usage names the model the request went to, so its usage can be priced. The
// name comes from the profile, because the guest that reports the usage is not trusted with it.
export function toPriceableEvent(event: ModelEvent, profile: ProviderProfile): ModelEvent {
  if (event.kind !== 'failed' || event.usage === undefined) {
    return event;
  }

  return {
    ...event,
    source: { provider: PROVIDERS[profile.api], api: profile.api, model: profile.model },
  };
}
