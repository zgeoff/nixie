import { expect, test } from 'bun:test';
import { buildPromptRegistry } from './build-prompt-registry.ts';

test.each(['persona', 'conversation', 'placement', 'output', 'safetyDelivered', 'safety'])(
  'it refuses a place named %s, which is a part of the prompt itself',
  (name) => {
    expect(() =>
      buildPromptRegistry({
        placements: { [name]: { text: 'Put a seed in the tin.', features: ['seeds'] } },
      }),
    ).toThrow(`the session prompt has its own part named ${name};`);
  },
);
