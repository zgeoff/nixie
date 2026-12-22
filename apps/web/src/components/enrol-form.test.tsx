import { expect, mock, test } from 'bun:test';
import { buildQueryUtils, sessionCookieName } from '@heynixie/contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { systemClock } from '@zgeoff/std';
import { renderToString } from 'react-dom/server';
import { buildBrowserClient } from '../client/build-browser-client';
import { browserCookies } from '../test-utils/mocks/browser-cookies';
import { store } from '../test-utils/mocks/store';
import { render } from '../test-utils/render';
import { sendTestRequest } from '../test-utils/send-test-request';
import { NixieClientContext } from '../utils/nixie-client-context';
import { EnrolForm } from './enrol-form';

test('it enrols the browser with a code and the device name', async () => {
  const user = userEvent.setup();
  const onEnrolled = mock<() => void>();

  await store.enrolmentCodes.create({ code: 'k7p-2xq' });

  const rendered = render(<EnrolForm onEnrolled={onEnrolled} />);

  await user.type(rendered.getByLabelText('Enrolment code'), 'k7p-2xq');
  await user.clear(rendered.getByLabelText('Device name'));
  await user.type(rendered.getByLabelText('Device name'), 'laptop');
  await user.click(rendered.getByRole('button', { name: 'Enrol' }));

  await waitFor(() => {
    expect(onEnrolled).toHaveBeenCalledOnce();
  });

  expect(store.sessions.findFirst((query) => query.where({ deviceName: 'laptop' }))).toBeDefined();
});

test('it leaves the session cookie to the API response', async () => {
  const user = userEvent.setup();
  const onEnrolled = mock<() => void>();

  await store.enrolmentCodes.create({ code: 'k7p-2xq' });

  const rendered = render(<EnrolForm onEnrolled={onEnrolled} />);

  await user.type(rendered.getByLabelText('Enrolment code'), 'k7p-2xq');
  await user.click(rendered.getByRole('button', { name: 'Enrol' }));

  await waitFor(() => {
    expect(onEnrolled).toHaveBeenCalledOnce();
  });

  const session = store.sessions.findFirst((query) => query.where({ deviceName: 'Browser' }));

  expect(session).toMatchObject({ token: browserCookies.get(sessionCookieName) });
  expect(globalThis.document.cookie).toBe('');
});

test('it explains a code the API refuses', async () => {
  const user = userEvent.setup();
  const onEnrolled = mock<() => void>();
  const rendered = render(<EnrolForm onEnrolled={onEnrolled} />);

  await user.type(rendered.getByLabelText('Enrolment code'), 'not-a-code');
  await user.click(rendered.getByRole('button', { name: 'Enrol' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('That code is unknown, used or lapsed. Ask nixie for a new one.');
  expect(onEnrolled).not.toHaveBeenCalled();
});

test('it renders every control disabled on the server, before React can take the text', () => {
  const client = buildBrowserClient(sendTestRequest);
  const nixie = { client, clock: systemClock, queryUtils: buildQueryUtils(client) };

  const markup = renderToString(
    <NixieClientContext value={nixie}>
      <QueryClientProvider client={new QueryClient()}>
        <EnrolForm onEnrolled={() => {}} />
      </QueryClientProvider>
    </NixieClientContext>,
  );

  expect([
    (markup.match(/<input[^>]*disabled=""/gu) ?? []).length,
    /<button[^>]*disabled=""[^>]*>Enrol<\/button>/u.test(markup),
  ]).toStrictEqual([2, true]);
});
