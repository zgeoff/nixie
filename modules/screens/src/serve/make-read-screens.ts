import type { WiredReadPort } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { ScreensRead } from '../types.ts';
import type { ReadScreens, ScreensHost } from './types.ts';

type ReadWith = WiredReadPort<[work: (tx: ScreensRead) => Promise<void>], void>;

// Reads the feature's own tables from outside an operation, in one transaction for each call.
export function makeReadScreens(host: Pick<ScreensHost, 'read'>, readWith: ReadWith): ReadScreens {
  return async <T>(work: (tx: ScreensRead) => Promise<T>): Promise<T> => {
    const read: { result: { readonly value: T } | null } = { result: null };

    await host.read((wired) =>
      readWith(wired, async (tx) => {
        read.result = { value: await work(tx) };
      }),
    );

    invariant(read.result !== null, 'the read ran');

    return read.result.value;
  };
}
