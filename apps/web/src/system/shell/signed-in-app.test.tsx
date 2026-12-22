import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { SignedInApp } from './signed-in-app.tsx';

test('it opens the list of what keeps failing from the line on the home page', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'kernel.questions': [],
    'kernel.status': {
      holds: [],
      failing: [{ worker: 'kernel.due', times: 9, sinceMs: 0, reason: 'the disk is full' }],
      leftOut: [],
    },
  });

  const rendered = render(
    <SignedInApp
      client={{ ...stub.nixie.client, follow: buildLiveStreams().clientFollow }}
      modules={[]}
      now={() => 600_000}
      onSignedOut={() => {}}
      you={{ id: 'actor-you', label: 'You' }}
    />,
  );

  const link = await rendered.findByRole('link', { name: 'See what fails' });

  await user.click(link);

  const row = await rendered.findByText(/kernel\.due keeps failing/u);

  expect(row).toHaveTextContent('the disk is full. nixie keeps trying.');
});
