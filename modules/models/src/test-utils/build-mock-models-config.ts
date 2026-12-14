import { faker } from '@faker-js/faker';
import type { LoopProfile } from '../loop/loop-profile';
import type { ModelsConfig } from '../types';
import { buildMockLoopProfile } from './build-mock-loop-profile';

interface ModelsConfigOverrides {
  readonly profiles?: Readonly<Record<string, Partial<LoopProfile>>>;
  readonly roles?: Partial<ModelsConfig['roles']>;
  readonly selectable?: ModelsConfig['selectable'];
}

export function buildMockModelsConfig(overrides: ModelsConfigOverrides = {}): ModelsConfig {
  const profileOverrides = overrides.profiles ?? {
    [faker.helpers.slugify(faker.lorem.words(2))]: {},
  };

  const profiles = Object.fromEntries(
    Object.entries(profileOverrides).map(([id, profile]) => [
      id,
      buildMockLoopProfile({ id, ...profile }),
    ]),
  );

  const [first = ''] = Object.keys(profiles);

  return {
    profiles,
    roles: { conversation: first, ...overrides.roles },
    selectable: overrides.selectable ?? [],
    limits: {
      taskRun: { default: { turns: 25, dollars: 2 }, max: { turns: 100, dollars: 10 } },
      day: { turns: 1000, turnCap: 2000 },
      month: { turns: 20_000 },
      unansweredRequests: 3,
      modelCallsPerTurn: 100,
    },
  };
}
