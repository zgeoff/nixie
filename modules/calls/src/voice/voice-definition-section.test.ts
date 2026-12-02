import { expect, test } from 'bun:test';
import { readVoiceDefinitions, voiceDefinitionSection } from './voice-definition-section';

test('#readVoiceDefinitions keeps a stored voice section written before the approval line, with the default approval line', () => {
  const form = {
    voice: {
      voice: 'cedar',
      holdAfterMs: 2200,
      pricePerMinuteMicros: 41_000,
      lines: {
        holding: 'Bear with me.',
        reconnect: 'Lost you for a moment.',
        couldntFinish: 'That one got away from me.',
        budget: 'The call money has run out.',
      },
    },
  };

  const section = voiceDefinitionSection.parseForm(form);

  expect(readVoiceDefinitions({ voice: section })).toStrictEqual({
    voice: 'cedar',
    holdAfterMs: 2200,
    pricePerMinuteMicros: 41_000,
    lines: {
      holding: 'Bear with me.',
      reconnect: 'Lost you for a moment.',
      couldntFinish: 'That one got away from me.',
      needsApproval: "That needs your approval. I've put it on your screen.",
      budget: 'The call money has run out.',
    },
  });
});
