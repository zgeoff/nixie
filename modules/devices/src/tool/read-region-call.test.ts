import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestDevices } from '../test-utils';
import { seedWidget } from '../test-utils/seed-widget';

async function setupTest() {
  const ctx = await startTestDevices({ fetching: { allowedHosts: [] } });
  const device = await ctx.seed.screenOnDevice();

  ctx.streams.open(device.deviceID, { width: 1920, height: 480, pixelRatio: 1 });

  await ctx.seed.layout(device.deviceID);

  return {
    ...ctx,
    device,
    showPage: async (extra: Partial<Parameters<typeof seedWidget>[1]>) => {
      const instance = await seedWidget(ctx, { html: '<p>x</p>', ...extra });

      return ctx.call('device.region', { device: device.deviceID, region: 'pond', instance });
    },
    publish: async (urls: string[]) => {
      const written = await ctx.call('widget.write', {
        name: 'River',
        files: [{ path: 'index.html', body: '<p>Weather</p>' }],
        sources: urls.map((url) => ({ url })),
      });

      invariant(written.status === 'ok');

      const widget = written.result['widget'];
      const revision = written.result['revision'];

      invariant(typeof widget === 'string' && typeof revision === 'string');

      return ctx.call('widget.publish', { widget, revision });
    },
  };
}

test('it asks the decision point about each host that the page declares, as a read', async () => {
  const ctx = await setupTest();

  const device = ctx.device.deviceID;

  const instance = await seedWidget(ctx, {
    html: '<p>x</p>',
    fetches: [
      { url: 'https://tides.example/today' },
      { url: 'https://tides.example/week' },
      { url: 'https://weather.example/now' },
    ],
  });

  const prepared = await ctx.prepare('device.region', { device, region: 'pond', instance });

  expect(prepared).toMatchObject({
    destinations: ['tides.example', 'weather.example'],
    effects: ['note', 'read'],
  });
});

test('it leaves a page with no fetch as it was, with no destination', async () => {
  const ctx = await setupTest();
  const instance = await seedWidget(ctx, { html: '<p>x</p>' });

  const prepared = await ctx.prepare('device.region', {
    device: ctx.device.deviceID,
    region: 'pond',
    instance,
  });

  expect(prepared).toMatchObject({ destinations: [] });
});

test.each([
  ['a URL with credentials', 'https://user:pass@tides.example/today'],
  ['a host with no dot', 'https://intranet/today'],
  ['a private address', 'https://10.0.0.5/today'],
])('it refuses a fetch of %s', async (_title, url) => {
  const ctx = await setupTest();
  const outcome = await ctx.publish([url]);

  expect(outcome).toMatchObject({ status: 'ok', refusalCode: 'BAD_FETCH' });
});

test('it refuses a plain http URL, which the page cannot declare', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.publish(['http://tides.example/today']);

  expect(outcome).toMatchObject({ status: 'ok', refusalCode: 'INVALID_PAGE' });
});

test('it refuses a fetch declared twice', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.publish(['https://tides.example/today', 'https://tides.example/today']);

  expect(outcome).toMatchObject({ status: 'ok', refusalCode: 'BAD_FETCH' });
});

test('it shows a page that names an approved package', async () => {
  const ctx = await setupTest();

  await ctx.seed.package('chart.js@4.4.6', { 'dist/chart.js': 'var Chart = 1;' });

  const outcome = await ctx.showPage({ packages: ['chart.js@4.4.6'] });
  const layout = await ctx.readLayout(ctx.device.deviceID);

  expect(outcome).toMatchObject({ status: 'ok' });

  expect(layout?.regions.find((region) => region.name === 'pond')?.shown?.content).toMatchObject({
    kind: 'html',
    packages: ['chart.js@4.4.6'],
  });
});

test('it lists the packages and the fetch URLs of a page and never its markup', async () => {
  const ctx = await setupTest();

  await ctx.seed.package('chart.js@4.4.6', { 'dist/chart.js': 'var Chart = 1;' });

  await ctx.showPage({
    html: '<script>/* secret-markup */</script>',
    packages: ['chart.js@4.4.6'],
    fetches: [{ url: 'https://tides.example/today', refreshMinutes: 30 }],
  });

  const listed = await ctx.call('device.list', {});

  expect(JSON.stringify(listed)).not.toContain('secret-markup');
  expect(JSON.stringify(listed)).toContain('chart.js@4.4.6');
  expect(JSON.stringify(listed)).toContain('https://tides.example/today');
});
