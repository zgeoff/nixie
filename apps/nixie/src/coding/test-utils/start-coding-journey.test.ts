import { expect, test } from 'bun:test';
import { toSettledResult } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startCodingJourney } from './start-coding-journey.ts';

test('it starts a session over the real network with the key you gave, and follows it to its end', async () => {
  const ctx = await startCodingJourney();

  await ctx.connect('pear-pear-pear-pear');
  await ctx.act('places.mark', { places: [{ place: 'code.example' }] });

  const started = await ctx.assistant.act('coding.start', {
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
  });

  const [session] = ctx.gateway.sessions.values();

  Object.assign(session ?? {}, { state: 'exited', harness: 'exited', result: 'The gate closes.' });
  ctx.gateway.emit({ session: session?.id ?? '', kind: 'exited', at: 1, detail: null });

  invariant(started.kind === 'done', JSON.stringify(started));

  const page = await waitFor(async () => {
    const opened = await ctx.act('coding.open', { codingID: started.value.codingID });

    expect(opened).toMatchObject({ state: 'ended' });

    return opened;
  });

  expect({ session, page }).toMatchObject({
    session: { name: 'Fix the gate', prompt: 'Make the gate close.', daemon: 'studio' },
    page: { name: 'Fix the gate', state: 'ended' },
  });
});

test('it asks for another key once the service refuses the one it has', async () => {
  const ctx = await startCodingJourney();

  await ctx.connect('plum-plum-plum-plum');

  // The search waits for a key that the service takes.
  void toSettledResult(ctx.assistant.act('coding.find-sessions', {}));

  const service = await waitFor(async () => {
    const read = await ctx.act('coding.read-service', {});

    expect(read).toMatchObject({ service: { keyRefused: 'it does not take this key' } });

    return read;
  });

  expect({ service, calls: ctx.gateway.calls }).toMatchObject({
    service: { service: { url: 'https://coding.example' } },
    calls: [],
  });
});
