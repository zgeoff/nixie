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

test('it opens on its close button and keeps its actions, facts and footer in view', () => {
  const rendered = render(
    <SidePanel
      actions={<button type="button">Copy</button>}
      closeLabel="Close bed details"
      facts="Took 2 minutes"
      footer="1 of 4"
      heading="Beds"
      onClose={() => {}}
      placement={{ kind: 'beside', side: 'right' }}
    >
      Herb spiral
    </SidePanel>,
  );

  const panel = rendered.getByRole('dialog', { name: 'Beds' });

  expect(rendered.getByRole('button', { name: 'Close bed details' })).toHaveFocus();
  expect(panel).toHaveAttribute('data-side', 'right');
  expect(panel).toHaveTextContent('Took 2 minutes');
  expect(panel).toHaveTextContent('1 of 4');
});
