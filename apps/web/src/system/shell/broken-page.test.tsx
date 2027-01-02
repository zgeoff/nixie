import { expect, mock, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { BrokenPage } from './broken-page.tsx';

function setupTest() {
  return { user: userEvent.setup(), nixie: buildStubNixie({}).nixie, reset: mock(() => {}) };
}

test('it lets you retry a broken first page or leave it for another page', async () => {
  const ctx = setupTest();

  const rendered = renderWithRouter(
    <BrokenPage error={new Error('The tap broke')} reset={ctx.reset} />,
    { nixie: ctx.nixie },
  );

  const retry = await rendered.findByRole('button', { name: 'Open it again' });

  await ctx.user.click(retry);

  expect(ctx.reset).toHaveBeenCalledTimes(1);
  expect(rendered.getByRole('link')).toHaveAttribute('href', '/activity');
  expect(rendered.getByRole('alert')).toHaveTextContent('This page stopped working');
});
