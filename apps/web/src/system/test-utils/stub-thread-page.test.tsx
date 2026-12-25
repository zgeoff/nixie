import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from './build-stub-nixie.ts';
import { render } from './render.tsx';
import { StubThreadPage } from './stub-thread-page.tsx';

test('it leaves the thread when you change pages', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});
  const rendered = render(<StubThreadPage threadID="thread-1" />, { nixie: stub.nixie });

  await user.click(rendered.getByRole('button', { name: 'Change pages' }));

  expect(rendered.queryByText('the thread')).toBeNull();
  expect(rendered.getByText('another page')).toBeInTheDocument();
});
