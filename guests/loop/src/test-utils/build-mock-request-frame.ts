import type { FrameInput, JSONObject, LoopHostFrame, LoopTurnProfile } from '@heynixie/wire/loop';

export interface RequestFrameOverrides {
  readonly request?: number;
  readonly profile?: Partial<LoopTurnProfile>;
  readonly input?: Partial<FrameInput>;
  readonly output?: JSONObject;
}

type RequestFrame = Extract<LoopHostFrame, { type: 'request' }>;

// A request frame for an Anthropic API key at a test host, with one user message and no tools
export function buildMockRequestFrame(overrides: RequestFrameOverrides = {}): RequestFrame {
  return {
    type: 'request',
    request: overrides.request ?? 7,
    profile: {
      harness: 'loop',
      api: 'anthropic-messages',
      model: 'claude-sonnet-4-5',
      baseURL: 'https://loop-model.test',
      effort: 'high',
      cacheLifetime: 'short',
      credential: { kind: 'api_key' },
      ...overrides.profile,
    },
    input: {
      cacheKey: 'opening-41',
      system: 'You tend the garden log.',
      tools: [],
      messages: [{ role: 'user', content: [{ type: 'text', text: 'What grows in bed 3?' }] }],
      ...overrides.input,
    },
    ...(overrides.output === undefined ? {} : { output: overrides.output }),
  };
}
