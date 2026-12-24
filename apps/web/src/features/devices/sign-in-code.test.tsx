import { expect, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { SignInCode } from './sign-in-code.tsx';

test('it shows the code, where to type it and until when it works, and asks nixie to keep no copy', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'devices.issue-code': { kind: 'issued', code: 'FERNS-2345', expiresAtMs: 1_800_000_900_000 },
  });

  const rendered = render(<SignInCode />, { nixie: stub.nixie });

  await user.click(rendered.getByRole('button', { name: 'Sign in another browser' }));

  const code = await rendered.findByRole('status', { name: 'Enrolment code' });

  const text = rendered.container.textContent;

  expect(code).toHaveTextContent('FERNS-2345');
  expect(text).toContain(`Open ${globalThis.location.origin} in the other browser`);
  expect(rendered.container.querySelector('time')?.dateTime).toBe('2027-01-15T08:15:00.000Z');

  // no name for the press, so nixie keeps no answer under one
  expect(stub.calls).toStrictEqual([
    { operation: 'devices.issue-code', input: { clientActionID: expect.any(String) } },
  ]);
});

test('it offers a new code when the last one was used, under a new ID', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'devices.issue-code': { kind: 'reused' } });
  const rendered = render(<SignInCode />, { nixie: stub.nixie });

  await user.click(rendered.getByRole('button', { name: 'Sign in another browser' }));
  await rendered.findByText('That code was used or has ended. Get a new one.');

  stub.updateValue('devices.issue-code', {
    kind: 'issued',
    code: 'KOIKO-6789',
    expiresAtMs: 1_800_000_900_000,
  });

  await user.click(rendered.getByRole('button', { name: 'Get a new code' }));
  await rendered.findByText('KOIKO-6789');
  await rendered.findByText(/A code you got before this one still works until its own time\./u);

  const inputs = new Set(stub.calls.map((call) => JSON.stringify(call.input)));

  expect(inputs.size).toBe(2);
});

test('it says why no code came', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});
  const rendered = render(<SignInCode />, { nixie: stub.nixie });

  await user.click(rendered.getByRole('button', { name: 'Sign in another browser' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The code did not come.');
});
