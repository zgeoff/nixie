import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { seedWidget, startTestDevices } from '../test-utils';
import { readPageFrame } from './read-page-frame';
import { readPageImage } from './read-page-image';

async function setupTest() {
  const ctx = await startTestDevices();
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  const issue = async () => {
    const layout = await ctx.readLayout(device.deviceID);

    const pond = layout?.regions.find((region) => region.name === 'pond');
    const images = pond?.shown?.content.kind === 'html' ? (pond.shown.content.images ?? []) : [];

    return ctx.streams.tickets.issue(device.deviceID, 'pond', pond?.shown?.shownID ?? '', images);
  };

  const source = () => ({
    readProjects: () => ctx.projects,
    log: ctx.log,
    nowMs: ctx.clock.now(),
    streams: ctx.streams,
  });

  return {
    ...ctx,
    device,
    issue,
    readFrame: (ticket: string) =>
      readPageFrame(source(), ticket, 'https://nixie.test', 'index.html'),
    readImage: (ticket: string) => readPageImage(source(), ticket),
    fillPage: async (content: Parameters<typeof seedWidget>[1], minutes?: number) => {
      const instance = await seedWidget(ctx, content);

      return ctx.call('device.region', {
        device: device.deviceID,
        region: 'pond',
        instance,
        ...(minutes === undefined ? {} : { minutes }),
      });
    },
  };
}

test('#readPageFrame serves the page that a ticket was issued for, with its policy', async () => {
  const ctx = await setupTest();

  await ctx.fillPage({ html: '<p>ripples</p>' });

  const tickets = await ctx.issue();
  const frame = await ctx.readFrame(tickets.frame);

  expect([frame?.document.includes('<p>ripples</p>'), frame?.policy]).toStrictEqual([
    true,
    expect.stringContaining("connect-src 'none'"),
  ]);
});

test('#readPageFrame serves nothing for a ticket that nobody issued', async () => {
  const ctx = await setupTest();

  await ctx.fillPage({ html: '<p>ripples</p>' });

  const served = await ctx.readFrame('0e0b4b3e-0000-4000-8000-000000000000');

  expect(served).toBeNull();
});

test('#readPageFrame serves nothing once new content replaced the page', async () => {
  const ctx = await setupTest();

  await ctx.fillPage({ html: '<p>ripples</p>' });

  const tickets = await ctx.issue();

  await ctx.fillPage({ html: '<p>other</p>' });

  const served = await ctx.readFrame(tickets.frame);

  expect(served).toBeNull();
});

test('#readPageFrame serves nothing once the minutes of the page passed', async () => {
  const ctx = await setupTest();

  await ctx.fillPage({ html: '<p>ripples</p>' }, 1);

  const tickets = await ctx.issue();

  ctx.clock.advance(61_000);

  const served = await ctx.readFrame(tickets.frame);

  expect(served).toBeNull();
});

test('#readPageFrame names the URL of each declared image under the API origin', async () => {
  const ctx = await setupTest();

  await ctx.seed.image('k3x9m2p7qa');
  await ctx.fillPage({ html: '<p>ripples</p>', images: ['k3x9m2p7qa'] });

  const tickets = await ctx.issue();
  const frame = await ctx.readFrame(tickets.frame);

  expect(frame?.document).toContain(
    `"k3x9m2p7qa":"https://nixie.test/rpc/device/images/${tickets.images[0]?.ticket ?? ''}"`,
  );
});

test('#readPageImage serves a declared image by its ticket', async () => {
  const ctx = await setupTest();

  await ctx.seed.image('k3x9m2p7qa');
  await ctx.fillPage({ html: '<p>ripples</p>', images: ['k3x9m2p7qa'] });

  const tickets = await ctx.issue();
  const image = await ctx.readImage(tickets.images[0]?.ticket ?? '');

  expect(image).toMatchObject({ bytes: new Uint8Array([1, 2, 3]) });
});

test('#readPageImage serves nothing to the ticket of a frame', async () => {
  const ctx = await setupTest();

  await ctx.seed.image('k3x9m2p7qa');
  await ctx.fillPage({ html: '<p>ripples</p>', images: ['k3x9m2p7qa'] });

  const tickets = await ctx.issue();
  const served = await ctx.readImage(tickets.frame);

  expect(served).toBeNull();
});

test('#readPageImage serves nothing once new content replaced the page', async () => {
  const ctx = await setupTest();

  await ctx.seed.image('k3x9m2p7qa');
  await ctx.fillPage({ html: '<p>ripples</p>', images: ['k3x9m2p7qa'] });

  const tickets = await ctx.issue();

  await ctx.fillPage({ html: '<p>other</p>' });

  const served = await ctx.readImage(tickets.images[0]?.ticket ?? '');

  expect(served).toBeNull();
});

test('#readPageImage serves nothing once a forget removed the image', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.seed.image('k3x9m2p7qa');

  await ctx.fillPage({ html: '<p>ripples</p>', images: ['k3x9m2p7qa'] });

  const tickets = await ctx.issue();

  await ctx.removeKey(seeded.sequence);

  const served = await ctx.readImage(tickets.images[0]?.ticket ?? '');

  expect(served).toBeNull();
});

test('#readPageFrame opens script loading to the packages the page names and to no other approved one', async () => {
  const ctx = await setupTest();

  await ctx.seed.package('chart.js@4.4.6', { 'dist/chart.js': 'var Chart = 1;' });
  await ctx.seed.package('d3@7.9.0', { 'dist/d3.js': 'var d3 = 1;' });
  await ctx.fillPage({ html: '<p>x</p>', packages: ['chart.js@4.4.6'] });

  const tickets = await ctx.issue();
  const frame = await ctx.readFrame(tickets.frame);

  expect(frame?.policy).toContain('https://nixie.test/rpc/device/packages/chart.js@4.4.6/');
  expect(frame?.policy).not.toContain('d3@7.9.0');
  expect(frame?.policy).toContain("connect-src 'none'");
});

test('#readPageFrame opens nothing for a page that names no package', async () => {
  const ctx = await setupTest();

  await ctx.seed.package('chart.js@4.4.6', { 'dist/chart.js': 'var Chart = 1;' });
  await ctx.fillPage({ html: '<p>x</p>' });

  const tickets = await ctx.issue();
  const frame = await ctx.readFrame(tickets.frame);

  expect(frame?.policy).not.toContain('/rpc/device/packages/');
});

test('it rejects an approved package the widget did not declare before publishing', async () => {
  const ctx = await setupTest();

  await ctx.seed.package('d3@7.9.0', { 'dist/d3.js': 'var chart=1;' });

  const draft = await ctx.call('widget.write', {
    name: 'Chart',
    files: [
      {
        path: 'index.html',
        body: '<script src="/rpc/device/packages/d3@7.9.0/dist/d3.js"></script>',
      },
    ],
  });

  invariant(draft.status === 'ok');

  const widget = draft.result['widget'];
  const revision = draft.result['revision'];

  invariant(typeof widget === 'string' && typeof revision === 'string');

  const outcome = await ctx.call('widget.publish', { widget, revision });

  expect(outcome).toMatchObject({
    status: 'ok',
    result: {
      refused: 'INVALID_PAGE',
      errors: [expect.stringContaining('/rpc/device/packages/d3@7.9.0/dist/d3.js')],
    },
  });
});
