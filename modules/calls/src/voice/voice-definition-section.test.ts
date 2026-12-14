import { expect, test } from 'bun:test';
import { readVoiceDefinitions, voiceDefinitionSection } from './voice-definition-section';

test('#readVoiceDefinitions keeps reconnect and budget notices in a stored voice section', () => {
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
    pricePerMinuteMicros: 41_000,
    lines: {
      reconnect: 'Lost you for a moment.',
      budget: 'The call money has run out.',
    },
  });
});
