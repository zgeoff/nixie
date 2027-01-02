import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { ReadFailure } from './read-failure.tsx';

test.each([{ size: 'block' as const }, { size: 'inline' as const }])(
  'it announces what failed at once, and reads again on a press, as $size',
  async (row) => {
    const user = userEvent.setup();
    const handleRetry = mock(() => {});

    const rendered = render(
      <ReadFailure onRetry={handleRetry} reason="nixie did not answer." size={row.size}>
        The beds did not load.
      </ReadFailure>,
    );

    await user.click(rendered.getByRole('button', { name: 'Try again' }));

    expect({
      alert: rendered.getByRole('alert').textContent,
      retries: handleRetry.mock.calls.length,
    }).toStrictEqual({ alert: 'The beds did not load. nixie did not answer.', retries: 1 });
  },
);

test.each([{ size: 'block' as const }, { size: 'inline' as const }])(
  'it turns its button off while it reads again, and keeps the focus on it, as $size',
  async (row) => {
    const user = userEvent.setup();
    const handleRetry = mock(() => {});

    const rendered = render(
      <ReadFailure isRetrying onRetry={handleRetry} size={row.size}>
        The beds did not load.
      </ReadFailure>,
    );

    const button = rendered.getByRole('button', { name: 'Try again' });

    await user.click(button);

    expect({
      isOff: button.getAttribute('aria-disabled'),
      focused: document.activeElement,
      retries: handleRetry.mock.calls.length,
    }).toStrictEqual({ isOff: 'true', focused: button, retries: 0 });
  },
);

test('it has no button when there is no way to read again', () => {
  const rendered = render(<ReadFailure>The beds did not load.</ReadFailure>);

  expect(rendered.queryByRole('button')).toBeNull();
});
