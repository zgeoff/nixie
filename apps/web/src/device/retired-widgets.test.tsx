import { expect, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import { createDeviceSession } from '../test-utils/create-device-session';
import { deviceStore } from '../test-utils/mocks/device-store';
import { render } from '../test-utils/render';
import { AddDevicePage } from './add-device-page';

async function setupTest() {
  await createDeviceSession();

  return { user: userEvent.setup(), widgets: deviceStore.retiredWidgets };
}

test('it names every retired instance and keeps the project on cancellation', async () => {
  const ctx = await setupTest();

  await ctx.widgets.create({
    widget: 'w32j2x3q6a',
    name: 'Tides',
    instances: [
      { instance: 'a32j2x3q6b', name: 'Pier' },
      { instance: 'b32j2x3q6c', name: 'Beach' },
    ],
  });

  const rendered = render(<AddDevicePage />);

  const forget = await rendered.findByRole('button', { name: /Forget project Tides/u });

  await ctx.user.click(forget);

  expect(rendered.getByRole('list', { name: 'Retired instances' })).toHaveTextContent(
    /Pier.*Beach/u,
  );

  expect(rendered.getByText(/Copies exported outside nixie/u)).toBeTruthy();

  await ctx.user.click(rendered.getByRole('button', { name: 'Keep project' }));

  expect(rendered.queryByRole('button', { name: 'Forget for good' })).toBeNull();
  expect(ctx.widgets.all()).toHaveLength(1);
});

test('it removes a retired project only after the user confirms', async () => {
  const ctx = await setupTest();

  await ctx.widgets.create({ widget: 'w32j2x3q6a', name: 'Tides', instances: [] });

  const rendered = render(<AddDevicePage />);

  const forget = await rendered.findByRole('button', { name: /Forget project Tides/u });

  await ctx.user.click(forget);
  await ctx.user.click(rendered.getByRole('button', { name: 'Forget for good' }));
  await rendered.findByText('Project erasure started.');

  expect(ctx.widgets.all()).toStrictEqual([]);
});

test('it asks for a new confirmation if another instance appears before erasure', async () => {
  const ctx = await setupTest();
  const row = await ctx.widgets.create({ widget: 'w32j2x3q6a', name: 'Tides', instances: [] });

  const rendered = render(<AddDevicePage />);

  const forget = await rendered.findByRole('button', { name: /Forget project Tides/u });

  await ctx.user.click(forget);

  await ctx.widgets.update(row, {
    data(draft) {
      draft.instances.push({ instance: 'a32j2x3q6b', name: 'Harbour' });
    },
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Forget for good' }));
  await rendered.findByText('The project or its instances changed. Check the list again.');

  expect(rendered.queryByRole('button', { name: 'Forget for good' })).toBeNull();
  expect(ctx.widgets.all()).toHaveLength(1);
});
