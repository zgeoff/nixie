import type { AgentOptions, ChosenModel } from '../service/types.ts';
import type { GardenModel } from './types.ts';

interface GardenAsks {
  readonly model: GardenModel;
  readonly send: ChosenModel<null>['send'];
  readonly atOnce: number | undefined;
}

// The garden answers questions on the model it has for small requests, and on none for another role.
export function buildGardenAsks(parts: GardenAsks): NonNullable<AgentOptions<unknown>['asks']> {
  const model = parts.model;

  return {
    readModel: (_wired, _feature, role) => {
      if (!model.isSet || role !== 'small') {
        return Promise.resolve(null);
      }

      return Promise.resolve({
        kind: 'ready',
        provider: model.provider,
        choice: { provider: model.provider, model: model.name, effort: 'low' },
        profile: null,
        model: model.name,
        contextWindow: model.contextWindow,
        isPriced: true,
        reaches: [{ origin: 'https://models.garden.test' }],
        send: parts.send,
      });
    },
    ...(parts.atOnce === undefined ? {} : { atOnce: parts.atOnce }),
  };
}
