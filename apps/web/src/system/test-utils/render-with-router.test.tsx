import { expect, test } from 'bun:test';
import { Link } from '@tanstack/react-router';
import userEvent from '@testing-library/user-event';
import { buildStubNixie } from './build-stub-nixie.ts';
import { renderWithRouter } from './render-with-router.tsx';

test('it opens the route a link points at', async () => {
  const user = userEvent.setup();

  const rendered = renderWithRouter(<Link to="/activity">Activity</Link>, {
    nixie: buildStubNixie({}).nixie,
    routes: { '/activity': <p>activity page</p> },
  });

  const link = await rendered.findByRole('link', { name: 'Activity' });

  await user.click(link);
  await rendered.findByText('activity page');

  expect(rendered.router.state.location.pathname).toBe('/activity');
});
