import { UnwordableError } from '../words/unwordable-error.ts';

// Gives the words that need no more reads. A throw there comes again on each try, so it is told apart
// from a read that failed.
export function wordOrRefuse<T>(word: () => T): T {
  try {
    return word();
  } catch (error) {
    throw error instanceof UnwordableError
      ? error
      : new UnwordableError('the words could not be made', { cause: error });
  }
}
