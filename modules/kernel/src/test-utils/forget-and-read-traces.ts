import invariant from 'tiny-invariant';
import type { OperationMap } from '../types.ts';
import type { TestHost } from './start-test-host.ts';
import { waitForQuiet } from './wait-for-quiet.ts';

export interface ForgetCheck {
  // At least 8 plain characters that only the source brought in, so no key or sealed byte matches
  // them by chance, and JSON writes them as they are.
  readonly words: string;

  // Forgets the source, as the user would.
  readonly forget: () => Promise<unknown>;

  // The text of each file that nixie keeps beside the store, opened, under the file's name.
  readonly readFiles?: () => Promise<ReadonlyMap<string, string>>;
}

// Where the words are, such as "log: garden.noted", "store" or "file: first".
export interface ForgetTraces {
  readonly before: readonly string[];
  readonly after: readonly string[];
}

const PLAIN_WORDS = /^[ !#-[\]-~]{8,}$/u;

// Forgets the source, and says where its words were before and where they still are. The log is read
// with each sealed part opened, and the store as the bytes of its data file. A copy that names no
// source shows in after, so a test expects after to be empty and before to name each copy.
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

  const kinds = events
    .filter((event) => event.texts.some((text) => text.includes(check.words)))
    .map((event) => event.kind);

  const names = [...(files ?? [])]
    .filter(([, text]) => text.includes(check.words))
    .map(([name]) => name);

  return [
    ...[...new Set(kinds)].map((kind) => `log: ${kind}`),
    ...(stored.includes(check.words) ? ['store'] : []),
    ...names.map((name) => `file: ${name}`),
  ];
}
