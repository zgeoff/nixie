import type { LoopTurnProfile } from '@heynixie/wire/loop';
import { match } from 'ts-pattern';
import type { ModelAdapter } from '../types';
import { anthropicKeyAdapter } from './anthropic-key-adapter';
import { anthropicPlanAdapter } from './anthropic-plan-adapter';
import { chatgptPlanAdapter } from './chatgpt-plan-adapter';
import { openaiKeyAdapter } from './openai-key-adapter';

// One adapter for each pair of an API and a credential kind that a profile can give.
export function pickModelAdapter(profile: LoopTurnProfile): ModelAdapter {
  return match([profile.api, profile.credential.kind] as const)
    .with(['anthropic-messages', 'api_key'], () => anthropicKeyAdapter)
    .with(['anthropic-messages', 'claude_plan'], () => anthropicPlanAdapter)
    .with(['openai-responses', 'api_key'], () => openaiKeyAdapter)
    .with(['openai-responses', 'chatgpt_plan'], () => chatgptPlanAdapter)
    .with(
      ['anthropic-messages', 'chatgpt_plan'],
      ['openai-responses', 'claude_plan'],
      ([api, kind]) => {
        throw new Error(`no adapter sends a ${kind} credential to the ${api} API`);
      },
    )
    .exhaustive();
}
