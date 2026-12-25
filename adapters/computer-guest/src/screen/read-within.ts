import { toSettledResult } from '@zgeoff/std';

// how long the pages of the browser get to answer a look at the screen
const READ_LIMIT_MS = 3000;

// What a read of a page gives, or null when it fails or the page is too busy to answer in time.
export async function readWithin<Value>(read: Promise<Value>): Promise<Value | null> {
  const late = Promise.withResolvers<null>();

  const timer = setTimeout(() => {
    late.resolve(null);
  }, READ_LIMIT_MS);

  const settled = await Promise.race([toSettledResult(read), late.promise]);

  clearTimeout(timer);

  return settled?.status === 'fulfilled' ? settled.value : null;
}
