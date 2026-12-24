import type { startTestHost } from '@heynixie/kernel/test-utils';

type TestHost = Awaited<ReturnType<typeof startTestHost>>;

// The kind of each event of the log that still holds the words, oldest first.
export async function readWordTraces(
  testHost: Pick<TestHost, 'readOpenedLog'>,
  words: string,
): Promise<readonly string[]> {
  const events = await testHost.readOpenedLog();

  return events
    .filter((event) => event.texts.some((text) => text.includes(words)))
    .map((event) => event.envelope.kind);
}
