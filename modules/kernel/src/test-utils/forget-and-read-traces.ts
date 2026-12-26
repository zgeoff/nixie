import invariant from 'tiny-invariant';
import type { OperationMap } from '../types.ts';
import type { TestHost } from './start-test-host.ts';
import { waitForQuiet } from './wait-for-quiet.ts';

export interface ForgetCheck {
  // At least 8 plain characters that only the source brought in, so no key or sealed byte matches
  // them by chance, and JSON writes them as they are.
  readonly words: string;

  // Forgets the source, as the user would. The check then waits for the host's workers, so wait here
  // only for a removal that takes real time, such as from a disk.
  readonly forget: () => Promise<unknown>;

  // The text of each file that nixie keeps beside the store, opened, under the file's name. Throw on
  // one that doesn't open, because it stayed behind and nobody can say what it holds.
  readonly readFiles?: () => Promise<ReadonlyMap<string, string>>;
}

// Where the words are, with one entry for each event, such as "log: garden.noted", for the store and
// for each file, such as "file: first".
export interface ForgetTraces {
  readonly before: readonly string[];
  readonly after: readonly string[];
}

const PLAIN_WORDS = /^[ !#-[\]-~]{8,}$/u;

// Forgets the source, and says where its words were before and where they still are. The log is read
// with each sealed part opened, and the store as the bytes of its data file. Put the words only in
// the source, its own copies and the results that opened it, because a forget leaves any other text.
export async function forgetAndReadTraces(
  testHost: Pick<TestHost<OperationMap>, 'store' | 'readOpenedLog'>,
  check: ForgetCheck,
): Promise<ForgetTraces> {
  invariant(
    PLAIN_WORDS.test(check.words),
    'pass at least 8 plain characters as words, with no quote mark, backslash or line break',
  );

  const before = await readTraces(testHost, check);

  invariant(
    before.length > 0,
    'the words are nowhere before the forget, so it would prove nothing',
  );

  await check.forget();

  await waitForQuiet();

  const after = await readTraces(testHost, check);

  return { before, after };
}

async function readTraces(
  testHost: Pick<TestHost<OperationMap>, 'store' | 'readOpenedLog'>,
  check: ForgetCheck,
): Promise<readonly string[]> {
  const events = await testHost.readOpenedLog();
  const files = await check.readFiles?.();

  const stored = Buffer.from(testHost.store.readBytes());

  const holding = events.filter((event) =>
    [JSON.stringify(event.envelope), ...event.texts].some((text) => text.includes(check.words)),
  );

  const names = [...(files ?? [])]
    .filter((file) => file.some((text) => text.includes(check.words)))
    .map(([name]) => name);

  return [
    ...holding.map((event) => `log: ${event.envelope.kind}`),
    ...(stored.includes(check.words) ? ['store'] : []),
    ...names.map((name) => `file: ${name}`),
  ];
}
