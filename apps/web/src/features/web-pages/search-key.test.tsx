import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { SearchKey } from './search-key.tsx';

test('it dismisses removal when another device replaces the key', async () => {
  const user = userEvent.setup();
  const nixie = buildStubNixie({}).nixie;
  const connection = { provider: 'Kagi', isConnected: true, fingerprint: '11223344' };
  const page = render(<SearchKey connection={connection} />, { nixie });

  await user.click(page.getByRole('button', { name: 'Remove the key' }));

  page.rerender(<SearchKey connection={{ ...connection, fingerprint: '99887766' }} />);

  expect(page.queryByRole('button', { name: 'Remove it' })).toBeNull();
});
