import { expect, jest, onTestFinished, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import invariant from 'tiny-invariant';
import { createDeviceSession } from '../test-utils/create-device-session';
import { render } from '../test-utils/render';
import { PageRegion } from './page-region';

test('it asks the mounted page for a fresh report every 40 seconds', async () => {
  await createDeviceSession();

  jest.useFakeTimers();

  onTestFinished(() => {
    jest.useRealTimers();
  });

  const page = { id: crypto.randomUUID(), inputKey: crypto.randomUUID() };

  const rendered = render(
    <PageRegion
      region="bank"
      frame="water"
      page={page}
      shown="lake"
      inputs={{}}
      messages={[]}
      notices={[]}
      onFail={() => {}}
      onTouch={undefined}
    />,
  );

  const target = rendered.container.querySelector('iframe')?.contentWindow;

  invariant(target);

  const reports: unknown[] = [];

  target.addEventListener('message', (event) => {
    reports.push(event.data);
  });

  act(() => {
    globalThis.dispatchEvent(
      new MessageEvent('message', { source: target, data: { nixie: true, type: 'ready' } }),
    );
  });

  act(() => {
    jest.advanceTimersByTime(80_100);
  });

  // happy-dom posts a message on the timer it saved at start-up, which the fake clock never moves
  jest.useRealTimers();

  await waitFor(() => {
    expect(reports).toStrictEqual([
      { nixie: true, type: 'inputs', data: {}, inputKey: page.inputKey },
      { nixie: true, type: 'inspect' },
      { nixie: true, type: 'inspect' },
    ]);
  });
});
