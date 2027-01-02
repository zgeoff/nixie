import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { EnrolForm } from './enrol-form.tsx';

test('it keeps what you typed, and says why, when nixie refuses the code', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});

  const client = {
    ...stub.nixie.client,
    session: {
      ...stub.nixie.client.session,
      enrol: () => Promise.reject(new ORPCError('ENROLMENT_CODE_INVALID')),
    },
  };

  const rendered = render(<EnrolForm client={client} notice={null} onEnrolled={() => {}} />);
  const code = rendered.getByRole('textbox', { name: 'Enrolment code' });
  const name = rendered.getByRole('textbox', { name: 'Device name' });

  await user.type(code, 'fern-1234');
  await user.clear(name);
  await user.type(name, 'Shed tablet');
  await user.click(rendered.getByRole('button', { name: 'Enrol' }));

  const alert = await rendered.findByRole('alert');

  expect({
    alert: alert.textContent,
    fields: [code, name].map((field) => field.getAttribute('value')),
    isDisabled: rendered.getByRole('button', { name: 'Enrol' }).hasAttribute('disabled'),
  }).toStrictEqual({
    alert: 'That code is unknown, used or lapsed. Run nixie enrol-code on the host for a new one.',
    fields: ['fern-1234', 'Shed tablet'],
    isDisabled: false,
  });
});

test('it says where a browser and where a wall screen get their codes', () => {
  const stub = buildStubNixie({});

  const rendered = render(
    <EnrolForm client={stub.nixie.client} notice={null} onEnrolled={() => {}} />,
  );

  const page = rendered.getByRole('main');

  expect(page).toHaveTextContent('Run nixie enrol-code on the host for a code.');

  expect(page).toHaveTextContent(
    'For a screen on a wall, press Get a code on the All screens page of a browser that is signed in to nixie.',
  );
});

test('it explains where to get the code and how to recognise the device while filling the form', () => {
  const stub = buildStubNixie({});

  const rendered = render(
    <EnrolForm client={stub.nixie.client} notice="This session ended." onEnrolled={() => {}} />,
  );

  expect(rendered.getByRole('status')).toHaveTextContent('This session ended.');

  expect(rendered.getByRole('textbox', { name: 'Enrolment code' })).toHaveAccessibleDescription(
    /nixie enrol-code.*15 minutes/u,
  );

  expect(rendered.getByRole('textbox', { name: 'Device name' })).toHaveAccessibleDescription(
    /Devices/u,
  );
});
