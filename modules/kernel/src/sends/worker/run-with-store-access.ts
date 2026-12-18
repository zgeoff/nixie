import type { AttemptContext } from '../../types.ts';
import type { SendsDeps } from '../types.ts';

type StoreAccess = Pick<AttemptContext, 'read' | 'write'>;

// Gives one attempt or probe its feature's own tables. Each use is its own short transaction, so none
// stays open across the request, and a use after the work ends is refused.
export async function runWithStoreAccess<T>(
  deps: SendsDeps,
  feature: string,
  work: (access: StoreAccess) => Promise<T>,
): Promise<T> {
  let ended = false;

  const refuseLate = (): Promise<never> =>
    Promise.reject(new Error(`a send attempt of ${feature} used the store after it ended`));

  const access: StoreAccess = {
    read: (use) =>
      ended
        ? refuseLate()
        : deps.context.read((ktx) => use(deps.parts().actions.featureReadTx(ktx, feature))),
    write: (use) =>
      ended
        ? refuseLate()
        : deps.context.write((ktx) => use(deps.parts().actions.featureWriteTx(ktx, feature))),
  };

  try {
    return await work(access);
  } finally {
    ended = true;
  }
}
