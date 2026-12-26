import { expect, onTestFinished, test } from 'bun:test';
import { startStandInGemini } from './start-stand-in-gemini.ts';

function setupTest() {
  const gemini = startStandInGemini();

  onTestFinished(gemini.stop);

  return {
    gemini,
    ask: (key: string) =>
      fetch(`${gemini.url}/interactions`, {
        method: 'POST',
        headers: { 'x-goog-api-key': key },
        body: JSON.stringify({
          model: 'fern-ear-1',
          input: [
            { type: 'text', text: 'What creaks?' },
            { type: 'audio', mime_type: 'audio/ogg', data: 'AQID' },
          ],
        }),
      }),
  };
}

test('it answers a question with the scripted text, and keeps what it was asked', async () => {
  const ctx = setupTest();

  ctx.gemini.answerWith('A gate.');

  const reply = await ctx.ask('pear-pear-pear-pear');
  const text = await reply.text();

  expect([text.includes('A gate.'), ctx.gemini.questions]).toStrictEqual([
    true,
    [
      {
        model: 'fern-ear-1',
        prompt: 'What creaks?',
        mediaType: 'audio/ogg',
        part: { from: null, to: null },
        bytes: Uint8Array.from([1, 2, 3]),
      },
    ],
  ]);
});

test('it refuses a key that ends in wrong as Gemini does', async () => {
  const ctx = setupTest();

  const reply = await ctx.ask('pear-pear-wrong');
  const text = await reply.text();

  expect([reply.status, text.includes('API_KEY_INVALID'), ctx.gemini.questions]).toStrictEqual([
    400,
    true,
    [],
  ]);
});
