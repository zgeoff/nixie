import { expect, onTestFinished, test } from 'bun:test';
import { startWidgetSource } from './start-widget-source.ts';

function setupTest() {
  const widget = startWidgetSource();

  onTestFinished(widget.stop);

  return { widget };
}

test('it provides a new temperature each time the widget reads it', async () => {
  const ctx = setupTest();

  const first = await fetch(ctx.widget.url);
  const second = await fetch(ctx.widget.url);

  expect({ first: await first.json(), second: await second.json() }).toStrictEqual({
    first: { temperature: 20 },
    second: { temperature: 21 },
  });
});
