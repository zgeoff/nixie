import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { useQuery } from '@tanstack/react-query';
import { CatchBoundary } from '@tanstack/react-router';
import { userEvent } from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { BrokenPage } from './broken-page.tsx';

// A page that throws while nixie answers that it has no actors, inside the boundary that the router
// puts around each page.
function setupTest() {
  const logged = spyOn(console, 'error').mockImplementation(() => {});

  onTestFinished(() => {
    logged.mockRestore();
  });

  const stub = buildStubNixie({ 'kernel.actors': [], 'kernel.questions': [] });

  const OrchardPage = (): ReactNode => {
    const read = useQuery(buildOperationQuery(stub.nixie, 'kernel.actors', {}));

    if (read.data?.length === 0) {
      throw new Error('the orchard has no trees');
    }

    return <p>{read.data === undefined ? 'Loading…' : 'Three pear trees'}</p>;
  };

  // what stays on screen around the page
  const Shell = (): ReactNode => {
    const read = useQuery(buildOperationQuery(stub.nixie, 'kernel.questions', {}));

    return <p>{read.data === undefined ? 'Loading what waits' : 'Nothing waits on you'}</p>;
  };

  return {
    stub,
    user: userEvent.setup(),
    show: () =>
      renderWithRouter(
        <>
          <Shell />
          <CatchBoundary errorComponent={BrokenPage} getResetKey={() => 'orchard'}>
            <OrchardPage />
          </CatchBoundary>
        </>,
        { nixie: stub.nixie },
      ),
  };
}

test('it says that the page broke, and links to another page', async () => {
  const ctx = setupTest();
  const rendered = ctx.show();

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('This page stopped working');
  expect(rendered.getByRole('link')).toHaveAttribute('href', '/activity');
});

test('it keeps what the rest of the screen shows when you open the page again and nixie gives no answer', async () => {
  const ctx = setupTest();
  const rendered = ctx.show();

  const again = await rendered.findByRole('button', { name: 'Open it again' });
  const shell = await rendered.findByText('Nothing waits on you');

  ctx.stub.hold('kernel.actors');
  ctx.stub.hold('kernel.questions');

  await ctx.user.click(again);
  await rendered.findByText('Loading…');

  expect(shell).toHaveTextContent('Nothing waits on you');
});

test('it reads the page again when you open it again, and shows it once the answer is good', async () => {
  const ctx = setupTest();
  const rendered = ctx.show();

  const again = await rendered.findByRole('button', { name: 'Open it again' });

  ctx.stub.updateValue('kernel.actors', [{ id: 'actor-you', label: 'You' }]);

  await ctx.user.click(again);

  const page = await rendered.findByText('Three pear trees');

  expect(page).toBeInTheDocument();
  expect(rendered.queryByRole('alert')).toBeNull();
});
