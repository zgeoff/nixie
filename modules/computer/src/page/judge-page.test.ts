import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildControl } from '../test-utils/build-control.ts';
import { denyHost } from '../test-utils/deny-host.ts';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

async function setupTest() {
  const host = await startComputerHost({ policy: denyHost('reef.example') });

  host.desktop.web.set('https://tide.example/', {
    title: 'Tides',
    text: 'high at six',
    controls: [buildControl()],
    framed: [
      { origin: 'https://shore.example', text: 'sand' },
      { origin: 'https://reef.example', text: 'coral' },
    ],
  });

  host.desktop.web.set('https://shore.example/', {
    text: 'sand',
    framed: [{ origin: 'https://kelp.example', text: 'kelp' }],
  });

  return host;
}

test('it gives a page without the words of a denied site in a frame, and names the rule', async () => {
  const ctx = await setupTest();

  const opened = await ctx.assistant.act('computer.browser-open', {
    url: 'https://tide.example/',
  });

  expect(opened).toMatchObject({
    kind: 'done',
    value: {
      tabID: 't1',
      text: 'high at six\nsand',
      leftOut:
        'Part of the page is from a site that a rule denies, so its words and the picture were left out: you blocked reef.example',
    },
  });

  expect(JSON.stringify(opened)).not.toContain('coral');
});

test.each([
  ['computer.browser-screenshot', { tabID: 't1' }],
  ['computer.browser-screenshot', { tabID: 't1', control: 'E1' }],
  ['computer.browser-scroll', { tabID: 't1', to: 'down' }],
] as const)(
  'it gives no picture of a page with a denied site in a frame to %s with %j',
  async (name, input) => {
    const ctx = await setupTest();

    await ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

    const shot = await ctx.assistant.act(name, input);

    invariant(shot.kind === 'done', 'the page is read');

    expect(shot.value).toMatchObject({ leftOut: expect.stringContaining('you blocked reef') });
    expect(shot.value).not.toHaveProperty('picture');
  },
);

test('it gives no picture of a control that a frame of a denied site lay over', async () => {
  const ctx = await setupTest();

  ctx.desktop.web.set('https://shore.example/', { controls: [buildControl()] });

  await ctx.assistant.act('computer.browser-open', { url: 'https://shore.example/' });

  const [picture, front] = [
    { base64: '', width: 100, height: 20 },
    { kind: 'browser', tab: 't1', page: 1, address: 'https://shore.example/', title: 'A page' },
  ] as const;

  ctx.desktop.reply = (ask) =>
    ask.kind === 'picture-control'
      ? {
          kind: 'picture',
          picture,
          front,
          shown: ['https://shore.example', 'https://reef.example'],
        }
      : null;

  const shot = await ctx.assistant.act('computer.browser-screenshot', {
    tabID: 't1',
    control: 'E1',
  });

  invariant(shot.kind === 'done', 'the page is read');

  expect(shot.value).toMatchObject({ leftOut: expect.stringContaining('you blocked reef') });
  expect(shot.value).not.toHaveProperty('picture');
});

test('it refuses a blank page that a denied site wrote', async () => {
  const ctx = await setupTest();

  ctx.desktop.web.set('https://tide.example/', { text: 'high at six' });

  await ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  const shown = ctx.desktop.readPage('t1');

  ctx.desktop.reply = (ask) =>
    ask.kind === 'read'
      ? {
          kind: 'page',
          page: { ...shown, address: 'about:blank', frames: ['https://reef.example'] },
          isAtEnd: null,
          front: { kind: 'terminal' },
        }
      : null;

  const read = await ctx.assistant.act('computer.browser-read', { tabID: 't1' });

  expect(read).toMatchObject({ kind: 'refused', refusal: { kind: 'site-denied' } });
});

test('it keeps no download that came from a denied site', async () => {
  const ctx = await setupTest();

  ctx.desktop.web.set('https://shore.example/', { controls: [buildControl()] });

  const opened = await ctx.assistant.act('computer.browser-open', {
    url: 'https://shore.example/',
  });

  invariant(opened.kind === 'done', 'the page opens');

  // the site sends the browser on to another one for the file
  const shown = ctx.desktop.readPage('t1');

  ctx.desktop.reply = (ask) =>
    ask.kind === 'download'
      ? {
          kind: 'downloaded',
          from: 'https://reef.example',
          path: 'downloads/tides.csv',
          bytes: 12,
          page: shown,
          front: { kind: 'terminal' },
        }
      : null;

  const saved = await ctx.assistant.act('computer.browser-download', {
    viewID: opened.value.viewID,
    control: 'E1',
  });

  expect(saved).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'site-denied',
      message:
        'The file came from a site that a rule denies, so it was not kept: you blocked reef.example',
    },
  });

  expect(ctx.desktop.asked.at(-1)).toStrictEqual({
    kind: 'discard-download',
    path: 'downloads/tides.csv',
  });
});

test('it leaves nothing out of a page whose frames no rule denies', async () => {
  const ctx = await setupTest();

  const opened = await ctx.assistant.act('computer.browser-open', {
    url: 'https://shore.example/',
  });

  invariant(opened.kind === 'done', 'the page opens');

  expect(opened.value).toMatchObject({ text: 'sand\nkelp' });
  expect(opened.value).not.toHaveProperty('leftOut');
});

test('it refuses a page that shows another denied site each time it is read', async () => {
  const ctx = await startComputerHost({
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.impact.destinations.some((place) => place.id.startsWith('reef'))
          ? 'deny'
          : 'allow',
        reason: { text: 'no reefs', credits: [] },
      }),
  });

  ctx.desktop.web.set('https://tide.example/', { text: 'high at six' });

  await ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  const shown = ctx.desktop.readPage('t1');

  ctx.desktop.reply = (ask) =>
    ask.kind === 'read'
      ? {
          kind: 'page',
          page: { ...shown, frames: [`https://reef${String(ctx.desktop.asked.length)}.example`] },
          isAtEnd: null,
          front: { kind: 'terminal' },
        }
      : null;

  const read = await ctx.assistant.act('computer.browser-read', { tabID: 't1' });

  expect(read).toMatchObject({ kind: 'refused', refusal: { kind: 'site-denied' } });
});

test('it gives no part of a saved view once a rule denies the site of a frame in it', async () => {
  const denied = new Set<string>();

  const ctx = await startComputerHost({
    policy: (_wired, input) =>
      Promise.resolve({
        kind: input.impact.destinations.some((place) => denied.has(place.id)) ? 'deny' : 'allow',
        reason: { text: 'you blocked it', credits: [] },
      }),
  });

  ctx.desktop.web.set('https://tide.example/', {
    text: 'high at six',
    framed: [{ origin: 'https://reef.example', text: 'coral' }],
  });

  const opened = await ctx.assistant.act('computer.browser-open', {
    url: 'https://tide.example/',
  });

  invariant(opened.kind === 'done', 'the page opens');

  denied.add('reef.example');

  const read = await ctx.assistant.act('computer.browser-read', { viewID: opened.value.viewID });

  expect(read).toMatchObject({ kind: 'refused', refusal: { kind: 'site-denied' } });
});
