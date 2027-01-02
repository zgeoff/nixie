// The products and uses available before accounts could be shared. A later installation
// cannot extend a rule the user wrote for an earlier list.
export const FORMER_ACCOUNTS = [
  ...['openai-key', 'anthropic-key', 'openrouter', 'claude-plan', 'chatgpt-plan'].map(
    (provider) => ({
      feature: 'models',
      provider,
      previous: provider,
      purposes: ['conversation', 'activity', 'call-summary'],
    }),
  ),
  ...['openai', 'venice', 'gemini'].map((previous) => ({
    feature: 'images',
    provider: previous === 'openai' ? 'openai-key' : previous,
    previous,
    purposes: ['pictures'],
  })),
  { feature: 'calls', provider: 'xai', previous: null, purposes: ['live-speech'] },
  { feature: 'recordings', provider: 'gemini', previous: null, purposes: ['recordings'] },
] as const;
