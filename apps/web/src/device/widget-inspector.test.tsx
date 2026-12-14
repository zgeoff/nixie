import { expect, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import { deviceStore } from '../mocks/device-store';
import { createDeviceSession } from '../test-utils/create-device-session';
import { render } from '../test-utils/render';
import { AddDevicePage } from './add-device-page';

async function setupTest() {
  await createDeviceSession();

  return { user: userEvent.setup() };
}

test('it shows the published source as plain text only after the user opens a file', async () => {
  const ctx = await setupTest();

  const body = '<button>Open gate</button>';

  deviceStore.widgetVersions.push({
    detail: {
      widget: 'w3mz67ka9q',
      name: 'Reservoir',
      description: 'Water level',
      published: 'r2gm0htv23',
      draft: 'r3yz7mpw29',
      revision: 'r2gm0htv23',
      instances: [
        {
          instance: 'i32ywb1z7p',
          name: 'West',
          inputs: { depth: 8 },
          placements: [
            { device: 'Kitchen', region: 'side', layout: null },
            { device: 'Desk', region: 'top', layout: 'Work' },
          ],
        },
      ],
      files: [{ path: 'index.html', mediaType: 'text/html', size: body.length, text: true }],
    },
    source: { 'index.html': body },
  });

  const page = render(<AddDevicePage />);

  const toggle = await page.findByRole('button', { name: 'Reservoir' });

  expect(page.queryByText('Water level')).toBeNull();

  await ctx.user.click(toggle);

  const description = await page.findByText('Water level');

  expect(description).toBeVisible();
  expect(page.getByText(/Kitchen.*side/u)).toBeVisible();
  expect(page.getByText(/Desk.*top.*Work/u)).toBeVisible();
  expect(page.getByText(/"depth": 8/u)).toBeVisible();
  expect(page.queryByText(body)).toBeNull();

  await ctx.user.click(page.getByRole('button', { name: 'index.html' }));

  const source = await page.findByText(body);

  expect(source).toBeVisible();
  expect(page.queryByRole('button', { name: 'Open gate' })).toBeNull();

  await ctx.user.click(toggle);

  expect(page.queryByText(body)).toBeNull();
});

test('it distinguishes an unpublished draft and lists binary assets without opening them', async () => {
  const ctx = await setupTest();

  deviceStore.widgetVersions.push({
    detail: {
      widget: 'w3mz67ka9q',
      name: 'Sunrise',
      description: null,
      published: null,
      draft: 'r3yz7mpw29',
      revision: 'r3yz7mpw29',
      instances: [],
      files: [{ path: 'sun.png', text: false, mediaType: 'image/png', size: 52 }],
    },
    source: {},
  });

  const page = render(<AddDevicePage />);

  const toggle = await page.findByRole('button', { name: 'Sunrise' });

  await ctx.user.click(toggle);

  const draft = await page.findByText(/Draft · r3yz7mpw29/u);

  expect(draft).toBeVisible();
  expect(page.getByText(/sun.png/u)).toBeVisible();
  expect(page.queryByRole('button', { name: 'sun.png' })).toBeNull();
});
