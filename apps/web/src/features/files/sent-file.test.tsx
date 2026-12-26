import { expect, mock, onTestFinished, spyOn, test } from 'bun:test';
import type { OpenedFile } from '@heynixie/contract';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { SentFile } from './sent-file.tsx';

function setupTest() {
  const stub = buildStubNixie({});

  const openFile = mock<(file: string) => Promise<OpenedFile>>(() =>
    Promise.resolve({ kind: 'missing' }),
  );

  // The page's DOM follows a clicked link as a page load, so the test records each click instead.
  const click = spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue(undefined);

  onTestFinished(() => {
    click.mockRestore();
  });

  return {
    ...stub,
    user: userEvent.setup(),
    openFile,
    click,
    nixie: { ...stub.nixie, client: { ...stub.nixie.client, openFile } },
  };
}

test('it shows an image of a message inline, with its name and size', async () => {
  const ctx = setupTest();

  ctx.updateValue('files.open', { name: 'beds.png', mediaType: 'image/png', bytes: 48_213 });
  ctx.openFile.mockResolvedValue({ kind: 'opened', file: new File(['x'], 'beds.png') });

  const rendered = render(<SentFile file="file-1" />, ctx);

  const image = await rendered.findByRole('img', { name: 'beds.png' });

  expect(image).toHaveAttribute('src', expect.stringMatching(/^blob:/u));

  expect(rendered.getByRole('group', { name: 'File beds.png' })).toHaveTextContent(
    'beds.png · 47.1 KiB',
  );
});

test('it opens an image of a message in full size on a press', async () => {
  const ctx = setupTest();

  ctx.updateValue('files.open', { name: 'beds.png', mediaType: 'image/png', bytes: 48_213 });
  ctx.openFile.mockResolvedValue({ kind: 'opened', file: new File(['x'], 'beds.png') });

  const rendered = render(<SentFile file="file-1" />, ctx);

  const open = await rendered.findByRole('button', { name: 'Open beds.png full size' });

  await ctx.user.click(open);

  expect(rendered.getByRole('dialog', { name: 'beds.png' })).toHaveAttribute('open');
});

test('it reads any other file of a message only on a press, and downloads it under its name', async () => {
  const ctx = setupTest();

  ctx.updateValue('files.open', { name: 'plan.csv', mediaType: 'text/csv', bytes: 4 });
  ctx.openFile.mockResolvedValue({ kind: 'opened', file: new File(['pea,3'], 'plan.csv') });

  const rendered = render(<SentFile file="file-1" />, ctx);

  const chip = await rendered.findByRole('button', { name: 'Download plan.csv · 4 B' });

  const before = { text: chip.textContent, reads: ctx.openFile.mock.calls.length };

  await ctx.user.click(chip);

  await waitFor(() => {
    expect(ctx.click).toHaveBeenCalledTimes(1);
  });

  expect({
    before,
    downloads: ctx.click.mock.contexts,
    images: rendered.queryAllByRole('img'),
  }).toStrictEqual({
    before: { text: 'plan.csv · 4 B', reads: 0 },
    downloads: [
      expect.objectContaining({ download: 'plan.csv', href: expect.stringMatching(/^blob:/u) }),
    ],
    images: [],
  });
});

test('it shows a file of a message as forgotten once nixie holds no such file', async () => {
  const ctx = setupTest();

  ctx.updateResult('files.open', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'no-file' },
  });

  const rendered = render(<SentFile file="file-1" />, ctx);

  await rendered.findByText('File · Forgotten');

  expect({
    images: rendered.queryAllByRole('img'),
    buttons: rendered.queryAllByRole('button'),
  }).toStrictEqual({ images: [], buttons: [] });
});

test('it keeps the name and size of an image whose bytes went, with no image', async () => {
  const ctx = setupTest();

  ctx.updateValue('files.open', { name: 'beds.png', mediaType: 'image/png', bytes: 48_213 });

  ctx.openFile.mockResolvedValue({
    kind: 'refused',
    result: { kind: 'refused', refusal: { kind: 'no-file' } },
  });

  const rendered = render(<SentFile file="file-1" />, ctx);

  await rendered.findByText('beds.png · 47.1 KiB · Forgotten');

  expect(rendered.queryAllByRole('img')).toStrictEqual([]);
});

test('it says that a file of a message is unavailable when its download finds no bytes', async () => {
  const ctx = setupTest();

  ctx.updateValue('files.open', { name: 'plan.csv', mediaType: 'text/csv', bytes: 4 });

  const rendered = render(<SentFile file="file-1" />, ctx);

  const chip = await rendered.findByRole('button', { name: 'Download plan.csv · 4 B' });

  await ctx.user.click(chip);

  await expect(rendered.findByText('plan.csv · 4 B · Unavailable')).resolves.toBeVisible();
});
