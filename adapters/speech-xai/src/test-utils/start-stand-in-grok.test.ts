import { expect, onTestFinished, test } from 'bun:test';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { createGrokVoice } from '../create-grok-voice.ts';
import type { GrokEvent } from '../types.ts';
import { openLocalSocket } from './open-local-socket.ts';
import { startStandInGrok } from './start-stand-in-grok.ts';

function setupTest() {
  const service = startStandInGrok({ key: 'plum-key' });

  onTestFinished(() => service.stop());

  const toLocal = (url: string): URL => {
    const asked = new URL(url);

    return new URL(asked.pathname + asked.search, service.url);
  };

  const open = (key: string) =>
    createGrokVoice({ clock: systemClock }).open(
      {
        model: 'grok-voice-3.0',
        instructions: 'Speak briefly.',
        voice: 'eve',
        tools: [{ name: 'garden_dig', description: 'Dig.', inputSchema: { type: 'object' } }],
        signal: new AbortController().signal,
      },
      {
        secret: key,
        fetch: (url, init) =>
          fetch(toLocal(url), { headers: { authorization: `Bearer ${init.secret}` } }),
        connect: (url, init) =>
          openLocalSocket(toLocal(url), {
            headers: new Headers({ authorization: `Bearer ${init.secret}` }),
            signal: init.signal,
          }),
      },
    );

  return { service, open };
}

test('it carries a whole exchange over a real socket, with a tool in the middle', async () => {
  const ctx = setupTest();

  ctx.service.script({ use: [{ name: 'garden_dig', input: { beds: 2 } }] }, { say: 'Done.' });

  const opened = await ctx.open('plum-key');

  invariant(opened.kind === 'opened', 'the service took the key');

  const session = opened.session;

  onTestFinished(() => session[Symbol.asyncDispose]());

  const events: GrokEvent[] = [];

  const read = async (): Promise<void> => {
    for await (const event of session.events) {
      events.push(event);

      if (event.kind === 'asks') {
        await session.giveResults(
          event.id,
          event.requests.map((request) => ({ id: request.id, text: 'Two beds.' })),
        );
      } else if (event.kind === 'signal' && event.text === 'finished:2') {
        session.noteBrowser('drained:2');
      }
    }
  };

  void read();
  ctx.service.hear('Dig two beds.');

  await waitFor(() => {
    expect(events.at(-1)?.kind).toBe('quiet');
  });

  expect({
    words: events.filter((event) => event.kind === 'heard' || event.kind === 'spoke'),
    session: ctx.service.sessions.at(0),
  }).toStrictEqual({
    words: [
      { kind: 'heard', text: 'Dig two beds.' },
      { kind: 'spoke', text: 'Done.', isCutShort: false },
    ],
    session: {
      model: 'grok-voice-3.0',
      instructions: 'Speak briefly.',
      voice: 'eve',
      tools: ['garden_dig'],
      told: [],
      results: ['Two beds.'],
      heardBytes: 0,
    },
  });
});

test('it refuses a key that it does not know, as the real service does', async () => {
  const ctx = setupTest();

  const opened = await ctx.open('pear-key');

  expect(opened).toStrictEqual({ kind: 'key-refused' });
});

test('it opens no session while it is down', async () => {
  const ctx = setupTest();

  ctx.service.setDown(true);

  await expect(ctx.open('plum-key')).rejects.toThrow('the socket closed');
});
