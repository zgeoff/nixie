import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import { createRef } from 'react';
import invariant from 'tiny-invariant';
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

test('it gives the focus to the page heading when what opened it goes a moment after it closed', async () => {
  const opener = <button type="button">Open the bed</button>;

  const page = render(
    <main>
      <h1>Beds</h1>
      {opener}
    </main>,
  );

  page.getByRole('button', { name: 'Open the bed' }).focus();

  page.rerender(
    <main>
      <h1>Beds</h1>
      {opener}
      <Dialog heading="Herb spiral" onDismiss={null}>
        Six plants.
      </Dialog>
    </main>,
  );

  page.rerender(
    <main>
      <h1>Beds</h1>
      {opener}
    </main>,
  );

  await waitFor(() => {
    expect(page.getByRole('button', { name: 'Open the bed' })).toHaveFocus();
  });

  page.rerender(
    <main>
      <h1>Beds</h1>
    </main>,
  );

  await waitFor(() => {
    expect(page.getByRole('heading', { name: 'Beds' })).toHaveFocus();
  });
});

test('it follows the page heading to the next one when the page draws itself again', async () => {
  const page = render(
    <main>
      <h1 key="beds">Beds</h1>
      <button type="button">Open the bed</button>
    </main>,
  );

  page.getByRole('button', { name: 'Open the bed' }).focus();

  page.rerender(
    <main>
      <h1 key="beds">Beds</h1>
      <button type="button">Open the bed</button>
      <Dialog heading="Herb spiral" onDismiss={null}>
        Six plants.
      </Dialog>
    </main>,
  );

  page.rerender(
    <main>
      <h1 key="loading">Loading</h1>
    </main>,
  );

  await waitFor(() => {
    expect(page.getByRole('heading', { name: 'Loading' })).toHaveFocus();
  });

  page.rerender(
    <main>
      <h1 key="spiral">Herb spiral</h1>
    </main>,
  );

  await waitFor(() => {
    expect(page.getByRole('heading', { name: 'Herb spiral' })).toHaveFocus();
  });
});

test('it leaves the focus alone once you put it elsewhere, whatever goes after that', async () => {
  const heading = <h1>Beds</h1>;

  const draw = (hasOpener: boolean, hasDialog: boolean) => (
    <main>
      {heading}
      {hasOpener ? <button type="button">Open the bed</button> : null}
      <input aria-label="Name" />
      {hasDialog ? (
        <Dialog heading="Herb spiral" onDismiss={null}>
          Six plants.
        </Dialog>
      ) : null}
    </main>
  );

  const page = render(draw(true, false));

  page.getByRole('button', { name: 'Open the bed' }).focus();
  page.rerender(draw(true, true));
  page.rerender(draw(true, false));

  await waitFor(() => {
    expect(page.getByRole('button', { name: 'Open the bed' })).toHaveFocus();
  });

  page.getByLabelText('Name').focus();

  // an observer that starts later hears of a change after the dialog's own would have
  await new Promise((resolve) => {
    new MutationObserver(resolve).observe(document, { childList: true, subtree: true });

    page.rerender(draw(false, false));
  });

  expect(page.getByLabelText('Name')).toHaveFocus();
});

test('it gives the focus to the dialog below when what opened it had lost the focus', async () => {
  const heading = <h1>Beds</h1>;

  const draw = (hasTop: boolean) => (
    <>
      {heading}
      <Dialog heading="Add a bed" onDismiss={null}>
        Its name.
      </Dialog>
      {hasTop ? (
        <Dialog heading="Add a passkey" onDismiss={null}>
          It takes a moment.
        </Dialog>
      ) : null}
    </>
  );

  const page = render(draw(false));
  const focused = document.activeElement;

  invariant(focused instanceof HTMLElement, 'something has the focus');

  focused.blur();
  page.rerender(draw(true));
  page.rerender(draw(false));

  await waitFor(() => {
    expect(page.getByRole('heading', { name: 'Add a bed' })).toHaveFocus();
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
