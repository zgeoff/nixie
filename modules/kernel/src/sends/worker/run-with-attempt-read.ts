import type { AttemptContext } from '../../types.ts';
import type { SendsDeps } from '../types.ts';

// Gives one attempt or probe a read of its feature's own tables. Each read is its own short read
// transaction, so no transaction stays open across the request, and a read after the work ends is
// refused.
export async function runWithAttemptRead<T>(
  deps: SendsDeps,
  feature: string,
  work: (read: AttemptContext['read']) => Promise<T>,
): Promise<T> {
  let ended = false;

  const read: AttemptContext['read'] = (readWork) => {
    if (ended) {
      return Promise.reject(new Error(`a read ran after a send attempt of ${feature} ended`));
    }

    return deps.context.read((ktx) => readWork(deps.parts().actions.featureReadTx(ktx, feature)));
  };

  try {
    return await work(read);
  } finally {
    ended = true;
  }
}
