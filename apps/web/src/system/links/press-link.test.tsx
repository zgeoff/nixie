import { expect, expectTypeOf, test } from 'bun:test';
import { createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { InlineLink } from './inline-link.ts';
import { PressLink } from './press-link.ts';

test('it opens a page of the app with its search', async () => {
  const user = userEvent.setup();

  const page = renderWithRouter(
    <PressLink kind="plain" label="Beds" search={{ soil: 'clay' }} size="small" to="/beds" />,
    { nixie: buildStubNixie({}).nixie },
  );

  const link = await page.findByRole('link', { name: 'Beds' });

  await user.click(link);

  expect(page.router.state.location.href).toBe('/beds?soil=clay');
});

test('it takes only the paths of its router', () => {
  const rootRoute = createRootRoute();
  const beds = createRoute({ getParentRoute: () => rootRoute, path: '/beds' });
  const router = createRouter({ routeTree: rootRoute.addChildren([beds]) });

  type PressPath = Parameters<typeof PressLink<typeof router, '/', '/'>>[0]['to'];

  type InlinePath = Parameters<typeof InlineLink<typeof router, '/', '/'>>[0]['to'];

  expectTypeOf<'/beds'>().toExtend<PressPath>();
  expectTypeOf<'/bedz'>().not.toExtend<PressPath>();
  expectTypeOf<'/beds'>().toExtend<InlinePath>();
  expectTypeOf<'/bedz'>().not.toExtend<InlinePath>();
});

test('#InlineLink opens a page of the app', async () => {
  const user = userEvent.setup();

  const page = renderWithRouter(
    <p>
      See <InlineLink to="/beds">the beds</InlineLink>.
    </p>,
    { nixie: buildStubNixie({}).nixie },
  );

  const link = await page.findByRole('link', { name: 'the beds' });

  await user.click(link);

  expect(page.router.state.location.href).toBe('/beds');
});
