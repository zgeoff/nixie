import { faker } from '@faker-js/faker';
import type { LoopProfile } from '../loop/loop-harness-definition';

export function buildMockLoopProfile(overrides: Partial<LoopProfile> = {}): LoopProfile {
  return {
    id: faker.helpers.slugify(faker.lorem.words(2)),
    harness: 'loop',
    api: 'anthropic-messages',
    baseURL: faker.internet.url({ protocol: 'https', appendSlash: false }),
    credential: `deployment:${faker.lorem.word()}`,
    model: `${faker.lorem.word()}-${faker.number.int({ min: 1, max: 9 })}`,
    effort: 'medium',
    contextWindow: 200_000,
    images: { count: 100, bytes: 25_165_824 },
    cacheTTL: '5m',
    planLogin: false,
    toolSearch: true,
    prices: null,
    ...overrides,
  };
}
