import { expect, test } from 'bun:test';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createDeviceSession } from '../test-utils/create-device-session';
import { render } from '../test-utils/render';
import { WalletPage } from './wallet-page';

test('it opens on the month of the clock it is given', async () => {
  await createDeviceSession();

  const clock = createFakeClock({ startMs: Date.parse('2031-02-03T04:05:06.000Z') });
  const rendered = render(<WalletPage />, { clock });

  expect(rendered.getByLabelText('Month')).toHaveValue('2031-02');
});
