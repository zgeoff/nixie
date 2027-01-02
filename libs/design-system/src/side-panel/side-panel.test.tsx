import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { SidePanel } from './side-panel.tsx';

test('it opens as a dialog with the name of its heading', () => {
  const rendered = render(
    <SidePanel heading="Beds" onClose={() => {}} placement={{ kind: 'start' }}>
      Herb spiral
    </SidePanel>,
  );

  expect(rendered.getByRole('dialog', { name: 'Beds' })).toHaveAttribute('open');
});

test('it asks to close from its button', async () => {
  const handleClose = mock(() => {});

  const rendered = render(
    <SidePanel heading="Beds" onClose={handleClose} placement={{ kind: 'anchor', name: '--beds' }}>
      Herb spiral
    </SidePanel>,
  );

  await userEvent.click(rendered.getByRole('button', { name: 'Close' }));

  expect(handleClose).toHaveBeenCalledTimes(1);
});

test('it gives the focus back to what opened it', () => {
  const opener = <button type="button">Menu</button>;
  const page = render(<div>{opener}</div>);

  page.getByRole('button', { name: 'Menu' }).focus();

  page.rerender(
    <div>
      {opener}
      <SidePanel heading="Beds" onClose={() => {}} placement={{ kind: 'start' }}>
        Herb spiral
      </SidePanel>
    </div>,
  );

  page.rerender(<div>{opener}</div>);

  expect(page.getByRole('button', { name: 'Menu' })).toHaveFocus();
});
