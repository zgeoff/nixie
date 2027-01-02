import { expect, mock, test } from 'bun:test';
import type { OpenedFile } from '@heynixie/contract';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { reconnectBrowser } from '../../system/test-utils/reconnect-browser.ts';
import { render } from '../../system/test-utils/render.tsx';
import { NoteBody } from './note-body.tsx';

test('it says so when every item of a checklist is checked, and still offers them', async () => {
  const user = userEvent.setup();
  const shown: boolean[] = [];

  const rendered = render(
    <NoteBody
      checked={{
        isShown: false,
        onChange: (isShown) => {
          shown.push(isShown);
        },
      }}
      text=""
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  await user.click(rendered.getByRole('checkbox', { name: 'Show checked' }));

  expect(rendered.getByText('All items are checked.')).toBeVisible();
  expect(shown).toStrictEqual([true]);
});

test('it never loads a picture from another site, and links to it in its place', () => {
  const rendered = render(
    <NoteBody checked={null} text="![a map](https://maps.example/plan.png)" />,
    { nixie: buildStubNixie({}).nixie },
  );

  expect(rendered.queryByRole('img')).toBeNull();

  expect(rendered.getByRole('link', { name: 'image: a map' })).toHaveAttribute(
    'href',
    'https://maps.example/plan.png',
  );
});

test('it shows a picture that nixie stores', async () => {
  const nixie = buildStubNixie({}).nixie;

  const openFile = mock<(file: string) => Promise<OpenedFile>>(() =>
    Promise.resolve({ kind: 'opened', file: new File(['x'], 'plan.png') }),
  );

  const rendered = render(<NoteBody checked={null} text="![the plan](image:file-1)" />, {
    nixie: { ...nixie, client: { ...nixie.client, openFile } },
  });

  const picture = await rendered.findByRole('img', { name: 'the plan' });

  expect(picture).toHaveAttribute('src', expect.stringMatching(/^blob:/u));
  expect(openFile.mock.calls).toStrictEqual([['file-1']]);
});

test('it says that a picture nixie no longer stores is unavailable', async () => {
  const nixie = buildStubNixie({}).nixie;

  const openFile = mock<(file: string) => Promise<OpenedFile>>().mockResolvedValue({
    kind: 'missing',
  });

  const rendered = render(<NoteBody checked={null} text="![the plan](image:file-gone)" />, {
    nixie: { ...nixie, client: { ...nixie.client, openFile } },
  });

  await expect(rendered.findByText('Picture unavailable')).resolves.toBeVisible();
});

test('it keeps a picture on screen when reading it again fails, and reads it once more when you ask', async () => {
  const nixie = buildStubNixie({}).nixie;

  const openFile = mock<(file: string) => Promise<OpenedFile>>()
    .mockResolvedValueOnce({ kind: 'opened', file: new File(['x'], 'plan.png') })
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValue({ kind: 'opened', file: new File(['y'], 'plan.png') });

  const rendered = render(<NoteBody checked={null} text="![the plan](image:file-1)" />, {
    nixie: { ...nixie, client: { ...nixie.client, openFile } },
  });

  await rendered.findByRole('img', { name: 'the plan' });

  reconnectBrowser();

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The picture did not load.');
  expect(rendered.getByRole('img', { name: 'the plan' })).toBeVisible();

  await userEvent.click(rendered.getByRole('button', { name: 'Try again' }));

  await waitFor(() => {
    expect(rendered.queryByRole('alert')).toBeNull();
  });

  expect(openFile).toHaveBeenCalledTimes(3);
  expect(rendered.getByRole('img', { name: 'the plan' })).toBeVisible();
});

test('it offers to read a picture again when it did not load at all', async () => {
  const nixie = buildStubNixie({}).nixie;

  const openFile = mock<(file: string) => Promise<OpenedFile>>()
    .mockRejectedValueOnce(new TypeError('Failed to fetch'))
    .mockResolvedValue({ kind: 'opened', file: new File(['x'], 'plan.png') });

  const rendered = render(<NoteBody checked={null} text="![the plan](image:file-1)" />, {
    nixie: { ...nixie, client: { ...nixie.client, openFile } },
  });

  const retry = await rendered.findByRole('button', { name: 'Try again' });

  await userEvent.click(retry);

  await expect(rendered.findByRole('img', { name: 'the plan' })).resolves.toBeVisible();
});
