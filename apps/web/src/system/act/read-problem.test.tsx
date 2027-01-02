import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { ReadProblem } from './read-problem.tsx';

test('it draws nothing while the read is fine', () => {
  const page = render(
    <ReadProblem read={{ error: null, isError: false, isFetching: true, refetch: () => {} }}>
      The beds did not load.
    </ReadProblem>,
  );

  expect(page.container).toBeEmptyDOMElement();
});

test('it says why a read failed, and reads again on a press', async () => {
  const user = userEvent.setup();
  const refetch = mock(() => {});

  const page = render(
    <ReadProblem
      read={{ error: new TypeError('Failed to fetch'), isError: true, isFetching: false, refetch }}
    >
      The beds did not load.
    </ReadProblem>,
  );

  await user.click(page.getByRole('button', { name: 'Try again' }));

  expect(page.getByRole('alert')).toHaveTextContent(
    /The beds did not load\. nixie could not be reached\./u,
  );

  expect(refetch).toHaveBeenCalledTimes(1);
});

test('it says that what stays on screen answers an earlier filter', () => {
  const page = render(
    <ReadProblem
      read={{
        error: new TypeError('Failed to fetch'),
        isError: true,
        isFetching: false,
        refetch: () => {},
      }}
      showsEarlier
    >
      The beds did not load.
    </ReadProblem>,
  );

  expect(page.getByRole('alert')).toHaveTextContent(
    /The beds did not load\. These are still the earlier results\. nixie could not be reached\./u,
  );
});

test('it takes no second press while it reads again', async () => {
  const user = userEvent.setup();
  const refetch = mock(() => {});

  const page = render(
    <ReadProblem read={{ error: new Error('lost'), isError: true, isFetching: true, refetch }}>
      The beds did not load.
    </ReadProblem>,
  );

  await user.click(page.getByRole('button', { name: 'Try again' }));

  expect(refetch).not.toHaveBeenCalled();
});
