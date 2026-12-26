import { expect, test } from 'bun:test';
import { readNixieSettings } from '../config/read-nixie-settings.ts';
import { pickMemorySettings } from './pick-memory-settings.ts';

test('it gives memory every setting that the deployment made', () => {
  const picked = pickMemorySettings(
    readNixieSettings({
      NIXIE_MEMORY_PINNED_CORE_TOKENS: '1500',
      NIXIE_MEMORY_INDEX_TOKENS: '4000',
      NIXIE_MEMORY_INDEX_OPEN_TOPIC_ITEMS: '30',
      NIXIE_MEMORY_INDEX_TOPIC_PAGE: '100',
      NIXIE_MEMORY_TRIGGER_ITEMS: '5',
      NIXIE_MEMORY_TRIGGER_MIN_SCORE: '7.25',
      NIXIE_MEMORY_TRIGGER_MIN_SIMILARITY: '-0.5',
    }).settings,
  );

  expect(picked).toStrictEqual({
    pinnedCoreTokens: 1500,
    index: { tokens: 4000, openTopicItems: 30, topicPage: 100 },
    triggers: { items: 5, minScore: 7.25, minSimilarity: -0.5 },
  });
});

test('it leaves out each setting that the deployment left out, and keeps a 0', () => {
  const picked = pickMemorySettings(
    readNixieSettings({ NIXIE_MEMORY_INDEX_TOKENS: '0', NIXIE_MEMORY_TRIGGER_ITEMS: '0' }).settings,
  );

  expect(picked).toStrictEqual({ index: { tokens: 0 }, triggers: { items: 0 } });
});

test('it gives nothing when the deployment made none', () => {
  expect(pickMemorySettings(readNixieSettings({}).settings)).toBeNull();
});
