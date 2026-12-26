import { expect, onTestFinished, test } from 'bun:test';
import { startGoogleHost } from './start-google-host.ts';

test('it closes the Google server when the test ends', async () => {
  const host = await startGoogleHost();

  const url = host.google.url;

  onTestFinished(async () => {
    await expect(fetch(url)).rejects.toMatchObject({
      code: expect.stringMatching(/^(?:ECONNREFUSED|ConnectionRefused)$/u),
    });
  });
});
