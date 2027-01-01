import { expect, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import { MicrophoneContext } from '../../../system/microphone/microphone-context.ts';
import { buildStubMicrophone } from '../../../system/test-utils/build-stub-microphone.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../../system/test-utils/render.tsx';
import { VoiceTypingControl } from './voice-typing-control.tsx';

test('it offers to turn on voice typing when the browser has not asked for the microphone', async () => {
  const stub = buildStubMicrophone({ permission: 'prompt', answer: 'allow' });

  const rendered = render(
    <MicrophoneContext value={stub.microphone}>
      <VoiceTypingControl />
    </MicrophoneContext>,
    { nixie: buildStubNixie({}).nixie },
  );

  const button = await rendered.findByRole('button', { name: 'Turn on voice typing' });

  expect(button).toBeEnabled();
  expect(stub.readRequests()).toStrictEqual([]);
});

test('it asks for the microphone once, stops every track at once, and shows voice typing on', async () => {
  const user = userEvent.setup();
  const stub = buildStubMicrophone({ permission: 'prompt', answer: 'allow' });

  const rendered = render(
    <MicrophoneContext value={stub.microphone}>
      <VoiceTypingControl />
    </MicrophoneContext>,
    { nixie: buildStubNixie({}).nixie },
  );

  const button = await rendered.findByRole('button', { name: 'Turn on voice typing' });

  await user.click(button);

  const status = await rendered.findByRole('status');

  expect(status).toHaveTextContent('Voice typing on');
  expect(rendered.getByText('Tap the microphone on your keyboard to dictate.')).toBeVisible();
  expect(stub.readRequests()).toStrictEqual([{ audio: true }]);

  expect(stub.readTracks()).toStrictEqual([
    { kind: 'audio', readyState: 'ended', stop: expect.any(Function) },
  ]);

  expect(rendered.queryByRole('button')).toBeNull();
});

test('it shows voice typing on without asking again when the microphone is already allowed', async () => {
  const stub = buildStubMicrophone({ permission: 'granted', answer: 'allow' });

  const rendered = render(
    <MicrophoneContext value={stub.microphone}>
      <VoiceTypingControl />
    </MicrophoneContext>,
    { nixie: buildStubNixie({}).nixie },
  );

  const status = await rendered.findByRole('status');

  expect(status).toHaveTextContent('Voice typing on');
  expect(stub.readRequests()).toStrictEqual([]);
});

test('it shows how to unblock the microphone when the user blocks the prompt', async () => {
  const user = userEvent.setup();
  const stub = buildStubMicrophone({ permission: 'prompt', answer: 'block' });

  const rendered = render(
    <MicrophoneContext value={stub.microphone}>
      <VoiceTypingControl />
    </MicrophoneContext>,
    { nixie: buildStubNixie({}).nixie },
  );

  const button = await rendered.findByRole('button', { name: 'Turn on voice typing' });

  await user.click(button);

  const summary = await rendered.findByText('Voice typing blocked');

  await user.click(summary);

  expect(rendered.getByRole('list')).toHaveTextContent(
    'Allow the microphone for this site in your browser or web app settings.',
  );

  expect(rendered.getByRole('list')).toHaveTextContent(
    /iPhone or iPad.*Safari.*Website Settings.*Microphone.*Allow/u,
  );

  expect(rendered.getByRole('list')).toHaveTextContent(
    /Android.*Chrome.*Settings.*Site settings.*Microphone.*Allow/u,
  );

  expect(rendered.getByRole('list')).toHaveTextContent(
    'If access is still blocked, allow the microphone for your browser or app in your device settings.',
  );

  expect(rendered.getByRole('list')).toHaveTextContent(
    /On Android, open the device’s Settings and tap Apps\. Select your browser or installed app, tap Permissions, then Microphone/u,
  );
});

test('it shows how to unblock the microphone without asking when the site is already blocked', async () => {
  const stub = buildStubMicrophone({ permission: 'denied', answer: 'allow' });

  const rendered = render(
    <MicrophoneContext value={stub.microphone}>
      <VoiceTypingControl />
    </MicrophoneContext>,
    { nixie: buildStubNixie({}).nixie },
  );

  await rendered.findByText('Voice typing blocked');

  expect(
    rendered.getByText('Allow the microphone for this site in your browser or web app settings.', {
      exact: false,
    }),
  ).toBeInTheDocument();

  expect(stub.readRequests()).toStrictEqual([]);
});

test('it shows voice typing on once the user allows the microphone in the site settings', async () => {
  const stub = buildStubMicrophone({ permission: 'denied', answer: 'allow' });

  const rendered = render(
    <MicrophoneContext value={stub.microphone}>
      <VoiceTypingControl />
    </MicrophoneContext>,
    { nixie: buildStubNixie({}).nixie },
  );

  await rendered.findByText('Voice typing blocked');

  stub.setPermission('granted');

  const status = await rendered.findByRole('status');

  expect(status).toHaveTextContent('Voice typing on');
});

test('it offers to turn on voice typing again when the user closes the prompt', async () => {
  const user = userEvent.setup();
  const stub = buildStubMicrophone({ permission: 'prompt', answer: 'dismiss' });

  const rendered = render(
    <MicrophoneContext value={stub.microphone}>
      <VoiceTypingControl />
    </MicrophoneContext>,
    { nixie: buildStubNixie({}).nixie },
  );

  const button = await rendered.findByRole('button', { name: 'Turn on voice typing' });

  await user.click(button);

  const again = await rendered.findByRole('button', { name: 'Turn on voice typing' });

  expect(again).toBeEnabled();
  expect(stub.readRequests()).toHaveLength(1);
});

test('it shows how to unblock the microphone after a refusal when the browser cannot query the permission', async () => {
  const user = userEvent.setup();
  const stub = buildStubMicrophone({ permission: 'unsupported', answer: 'block' });

  const rendered = render(
    <MicrophoneContext value={stub.microphone}>
      <VoiceTypingControl />
    </MicrophoneContext>,
    { nixie: buildStubNixie({}).nixie },
  );

  const button = await rendered.findByRole('button', { name: 'Turn on voice typing' });

  await user.click(button);

  const summary = await rendered.findByText('Voice typing needs microphone access');

  expect(summary).toBeInTheDocument();
});

test('it asks again after a refusal once the user taps Try again', async () => {
  const user = userEvent.setup();
  const stub = buildStubMicrophone({ permission: 'unsupported', answer: 'block' });

  const rendered = render(
    <MicrophoneContext value={stub.microphone}>
      <VoiceTypingControl />
    </MicrophoneContext>,
    { nixie: buildStubNixie({}).nixie },
  );

  const button = await rendered.findByRole('button', { name: 'Turn on voice typing' });

  await user.click(button);

  const summary = await rendered.findByText('Voice typing needs microphone access');

  await user.click(summary);
  await user.click(rendered.getByRole('button', { name: 'Try again' }));

  const blockedAgain = await rendered.findByText('Voice typing needs microphone access');

  expect(blockedAgain).toBeInTheDocument();
  expect(stub.readRequests()).toHaveLength(2);
});

test('it reports a microphone that does not start, with a way to try again', async () => {
  const user = userEvent.setup();
  const stub = buildStubMicrophone({ permission: 'prompt', answer: 'missing' });

  const rendered = render(
    <MicrophoneContext value={stub.microphone}>
      <VoiceTypingControl />
    </MicrophoneContext>,
    { nixie: buildStubNixie({}).nixie },
  );

  const button = await rendered.findByRole('button', { name: 'Turn on voice typing' });

  await user.click(button);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The microphone did not start. Try again');
});

test('it says voice typing needs HTTPS when the page has no media devices', async () => {
  const stub = buildStubMicrophone({
    permission: 'prompt',
    answer: 'allow',
    hasMediaDevices: false,
  });

  const rendered = render(
    <MicrophoneContext value={stub.microphone}>
      <VoiceTypingControl />
    </MicrophoneContext>,
    { nixie: buildStubNixie({}).nixie },
  );

  const notice = await rendered.findByText('Voice typing needs nixie over HTTPS.');

  expect(notice).toBeInTheDocument();
});
