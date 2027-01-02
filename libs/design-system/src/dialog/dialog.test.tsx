import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import { createRef } from 'react';
import { Dialog } from './dialog.tsx';

test('it gives the focus back to what opened it', () => {
  const opener = <button type="button">Open the bed</button>;
  const page = render(<div>{opener}</div>);

  page.getByRole('button', { name: 'Open the bed' }).focus();

  page.rerender(
    <div>
      {opener}
      <Dialog heading="Herb spiral" onDismiss={null}>
        <button data-dialog-focus="" type="button">
          Water it
        </button>
      </Dialog>
    </div>,
  );

  page.rerender(<div>{opener}</div>);

  expect(page.getByRole('button', { name: 'Open the bed' })).toHaveFocus();
});

test('it gives the focus to the page heading when what opened it is gone', async () => {
  const page = render(
    <main>
      <h1>Beds</h1>
      <button type="button">Open the bed</button>
    </main>,
  );

  page.getByRole('button', { name: 'Open the bed' }).focus();

  page.rerender(
    <main>
      <h1>Beds</h1>
      <button type="button">Open the bed</button>
      <Dialog heading="Herb spiral" onDismiss={null}>
        Six plants.
      </Dialog>
    </main>,
  );

  page.rerender(
    <main>
      <h1>Beds</h1>
    </main>,
  );

  await waitFor(() => {
    expect(page.getByRole('heading', { name: 'Beds' })).toHaveFocus();
  });
});

test('it gives the focus to the part its caller names when what opened it is gone', async () => {
  const addButton = createRef<HTMLButtonElement>();

  const top = (
    <header>
      <h1>Beds</h1>
      <button ref={addButton} type="button">
        Add a bed
      </button>
    </header>
  );

  const page = render(
    <main>
      {top}
      <button type="button">Open the bed</button>
    </main>,
  );

  page.getByRole('button', { name: 'Open the bed' }).focus();

  page.rerender(
    <main>
      {top}
      <button type="button">Open the bed</button>
      <Dialog heading="Herb spiral" onDismiss={null} returnFocusTo={addButton}>
        Six plants.
      </Dialog>
    </main>,
  );

  page.rerender(<main>{top}</main>);

  await waitFor(() => {
    expect(page.getByRole('button', { name: 'Add a bed' })).toHaveFocus();
  });
});

test('it asks to close on a press outside', async () => {
  const user = userEvent.setup();
  const handleDismiss = mock(() => {});

  const page = render(
    <Dialog heading="Herb spiral" onDismiss={handleDismiss}>
      Six plants.
    </Dialog>,
  );

  await user.click(page.getByRole('dialog', { name: 'Herb spiral' }));

  expect(handleDismiss).toHaveBeenCalledTimes(1);
});

test('it stays open when a press that began inside ends outside', async () => {
  const user = userEvent.setup();
  const handleDismiss = mock(() => {});

  const page = render(
    <Dialog heading="Herb spiral" onDismiss={handleDismiss}>
      Six plants.
    </Dialog>,
  );

  const dialog = page.getByRole('dialog', { name: 'Herb spiral' });

  await user.pointer([
    { keys: '[MouseLeft>]', target: page.getByText('Six plants.') },
    { target: dialog },
    { keys: '[/MouseLeft]', target: dialog },
  ]);

  expect(handleDismiss).not.toHaveBeenCalled();
});

test('it keeps its place when its caller turns outside presses off', async () => {
  const user = userEvent.setup();
  const handleDismiss = mock(() => {});

  const page = render(
    <Dialog closesOnOutsidePress={false} heading="Herb spiral" onDismiss={handleDismiss}>
      Six plants.
    </Dialog>,
  );

  await user.click(page.getByRole('dialog', { name: 'Herb spiral' }));

  expect(handleDismiss).not.toHaveBeenCalled();
});

test('it opens again when the browser closes it while nothing may', async () => {
  const page = render(
    <Dialog heading="Herb spiral" onDismiss={null}>
      Six plants.
    </Dialog>,
  );

  page.container.querySelector('dialog')?.close();

  await waitFor(() => {
    expect(page.getByRole('dialog', { name: 'Herb spiral' })).toHaveAttribute('open');
  });
});

test('it ignores a file field that was closed with no file', () => {
  const handleDismiss = mock(() => {});

  const page = render(
    <Dialog heading="Herb spiral" onDismiss={handleDismiss}>
      <input aria-label="Picture" type="file" />
    </Dialog>,
  );

  page.getByLabelText('Picture').dispatchEvent(new Event('cancel', { bubbles: true }));

  expect(handleDismiss).not.toHaveBeenCalled();
});

test('it keeps what went wrong beside its buttons, out of the part that scrolls', () => {
  const page = render(
    <Dialog
      footer={<button type="button">Close</button>}
      heading="Herb spiral"
      onDismiss={null}
      status={<p role="alert">The bed was not saved.</p>}
    >
      Six plants.
    </Dialog>,
  );

  const footer = page.getByRole('button', { name: 'Close' }).closest('[data-size]');

  expect(footer).toContainElement(page.getByRole('alert'));
});
