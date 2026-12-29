import { expect, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { buildStubMicrophone } from '../test-utils/build-stub-microphone.ts';
import type { StubMicrophoneOptions } from '../test-utils/build-stub-microphone.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import { MicrophoneContext } from './microphone-context.ts';
import { useMicrophoneAccess } from './use-microphone-access.ts';

function setupTest() {
  const nixie = buildStubNixie({}).nixie;

  return {
    renderAccess: (options: StubMicrophoneOptions) => {
      const stub = buildStubMicrophone(options);
      const label = 'Ask for the microphone';

      const Access = (): ReactNode => {
        const microphone = useMicrophoneAccess();

        return (
          <>
            <p>access: {microphone.access}</p>
            <button onClick={microphone.request} type="button">
              {label}
            </button>
          </>
        );
      };

      const rendered = render(
        <MicrophoneContext value={stub.microphone}>
          <Access />
        </MicrophoneContext>,
        { nixie },
      );

      return {
        ...stub,
        rendered,
        press: () => userEvent.click(rendered.getByRole('button', { name: label })),
      };
    },
  };
}

test('it asks for the microphone once you press, lets go of it at once, and is on', async () => {
  const page = setupTest().renderAccess({ permission: 'prompt', answer: 'allow' });

  await page.rendered.findByText('access: not-asked');

  const before = [...page.readRequests()];

  await page.press();
  await page.rendered.findByText('access: on');
  await page.press();

  expect({ before, requests: page.readRequests(), tracks: page.readTracks() }).toStrictEqual({
    before: [],
    requests: [{ audio: true }],
    tracks: [{ kind: 'audio', readyState: 'ended', stop: expect.any(Function) }],
  });
});

test.each([
  ['unknown', 'a browser that hides access', { permission: 'unsupported', answer: 'allow' }],
  ['on', 'a site you allowed', { permission: 'granted', answer: 'allow' }],
  ['blocked', 'a site you blocked', { permission: 'denied', answer: 'allow' }],
  [
    'unavailable',
    'a page with no media devices',
    { permission: 'prompt', answer: 'allow', hasMediaDevices: false },
  ],
] as const)('it is %s for %s, and asks for nothing', async (access, _what, options) => {
  const page = setupTest().renderAccess(options);

  await page.rendered.findByText(`access: ${access}`);

  expect(page.readRequests()).toStrictEqual([]);
});

test.each([
  ['blocked', 'you block the prompt', { permission: 'prompt', answer: 'block' }],
  ['not-asked', 'you close the prompt', { permission: 'prompt', answer: 'dismiss' }],
  [
    'blocked',
    'a browser that hides the permission refuses',
    { permission: 'unsupported', answer: 'block' },
  ],
  ['failed', 'the device has no microphone', { permission: 'prompt', answer: 'missing' }],
] as const)('it is %s once %s, and asks again on another press', async (access, _what, options) => {
  const page = setupTest().renderAccess(options);
  const initial = options.permission === 'unsupported' ? 'unknown' : 'not-asked';

  await page.rendered.findByText(`access: ${initial}`);
  await page.press();
  await page.rendered.findByText(`access: ${access}`);
  await page.press();
  await page.rendered.findByText(`access: ${access}`);

  expect(page.readRequests()).toStrictEqual([{ audio: true }, { audio: true }]);
});

test('it is on once you allow the microphone in the site settings', async () => {
  const page = setupTest().renderAccess({ permission: 'denied', answer: 'allow' });

  await page.rendered.findByText('access: blocked');

  page.setPermission('granted');

  await expect(page.rendered.findByText('access: on')).resolves.toBeInTheDocument();
});
