import type { ModelProvider } from './types.ts';

export interface ModelAsk {
  // Names this request alone, so it shares no cache with another.
  readonly id: string;
  readonly system: string;
  readonly prompt: string;
  readonly maxTokens: number;
  readonly signal: AbortSignal;
}

// One request with no thread, no tools and no transcript. null when the model gave no whole answer,
// so a caller such as a status line shows what it had.
export async function askModel(provider: ModelProvider, ask: ModelAsk): Promise<string | null> {
  const events = provider.stream(
    {
      cacheKey: ask.id,
      system: ask.system,
      tools: [],
      messages: [{ role: 'user', text: ask.prompt }],
      maxTokens: ask.maxTokens,
    },
    ask.signal,
  );

  for await (const event of events) {
    if (event.kind === 'failed') {
      return null;
    }

    if (event.kind === 'answer') {
      const words = event.message.content
        .map((block) => (block.type === 'text' ? block.text : ''))
        .join('')
        .trim();

      return event.stop === 'end' && words !== '' ? words : null;
    }
  }

  return null;
}
