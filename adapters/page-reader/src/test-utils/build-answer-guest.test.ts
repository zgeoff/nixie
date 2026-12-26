import { expect, test } from 'bun:test';
import { encodeFrame } from '@heynixie/wire';
import { buildAnswerGuest } from './build-answer-guest.ts';

test('it builds a program that answers nothing when its input ends before the page', async () => {
  const script = new TextDecoder().decode(buildAnswerGuest({ links: [] }, 'Tides'));

  const program = Bun.spawn([process.execPath, '-e', script], {
    stdin: encodeFrame(new TextEncoder().encode('{}')),
    stdout: 'pipe',
    stderr: 'ignore',
  });

  const answer = await program.stdout.text();

  expect(answer).toBe('');
});

test('it builds a program that holds both messages', () => {
  const script = new TextDecoder().decode(buildAnswerGuest({ links: [] }, 'Tides'));

  expect(script).toInclude(String.raw`["{\"links\":[]}","Tides"]`);
});
