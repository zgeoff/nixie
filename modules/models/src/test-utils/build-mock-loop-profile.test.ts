import { expect, test } from 'bun:test';
import { loopProfileSchema } from '../loop/loop-profile-schema';
import { buildMockLoopProfile } from './build-mock-loop-profile';

test('it builds a loop profile that its schema reads back unchanged', () => {
  const profile = buildMockLoopProfile({ id: 'loop-main', model: 'claude-test-1' });

  const parsed = loopProfileSchema.parse({
    harness: 'loop',
    api: profile.api,
    base_url: profile.baseURL,
    credential: profile.credential,
    model: profile.model,
    effort: profile.effort,
    context_window: profile.contextWindow,
  });

  expect({ id: 'loop-main', ...parsed }).toStrictEqual(profile);
});
