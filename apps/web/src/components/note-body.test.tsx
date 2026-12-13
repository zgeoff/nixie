import { expect, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import { render } from '../test-utils/render';
import { NoteBody } from './note-body';

test('it hides checked items until the reader asks to see them', async () => {
  const user = userEvent.setup();

  const rendered = render(
    <NoteBody
      openItems="- [ ] 2. Sand the frame"
      text={'- [x] 1. Cut the wood\n- [ ] 2. Sand the frame'}
    />,
  );

  const show = rendered.getByRole('checkbox', { name: 'Show checked' });

  expect(rendered.queryByText(/Cut the wood/u)).toBeNull();
  expect(rendered.getByText(/Sand the frame/u)).toBeVisible();

  await user.click(show);

  expect(rendered.getByText(/Cut the wood/u)).toBeVisible();

  await user.click(show);

  expect(rendered.queryByText(/Cut the wood/u)).toBeNull();
});

test('it keeps the checked items accessible after the last open item is done', () => {
  const rendered = render(<NoteBody openItems="" text="- [x] 1. Paint the frame" />);

  expect(rendered.getByText('All items checked.')).toBeVisible();
  expect(rendered.getByRole('checkbox', { name: 'Show checked' })).toBeVisible();
});
