import { expect, test } from 'bun:test';
import { readWidgetPlacement } from '../widget/read-widget-placement';
import { seedWidget } from './seed-widget';
import { startTestDevices } from './start-test-devices';

test('it publishes the supplied page and creates its instance', async () => {
  const ctx = await startTestDevices();
  const instance = await seedWidget(ctx, { html: '<p>Lantern</p>' });
  const placed = await readWidgetPlacement(ctx.log, instance);

  expect(placed).toMatchObject({ instance, content: { kind: 'html', html: '<p>Lantern</p>' } });
});

test('it makes the supplied input values, event declarations and local files available at publication', async () => {
  const ctx = await startTestDevices();

  const instance = await seedWidget(ctx, {
    html: '<script src="./reef.js"></script>',
    files: [{ path: 'reef.js', body: 'console.log(nixie.inputs.day)' }],
    events: { select: { type: 'number' } },
    inputs: { day: 'Monday' },
  });

  const placed = await readWidgetPlacement(ctx.log, instance, ctx.projects.forScope('widgets'));

  expect(placed).toMatchObject({
    instance,
    content: {
      kind: 'html',
      widget: {
        files: [{ path: 'reef.js' }],
        inputs: { day: 'Monday' },
        events: { select: { type: 'number' } },
      },
    },
  });
});
