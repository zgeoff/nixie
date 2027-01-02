import { expect, mock, test } from 'bun:test';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildStubNixie } from './build-stub-nixie.ts';
import { reconnectBrowser } from './reconnect-browser.ts';
import { render } from './render.tsx';

test('it reads again what the page shows', async () => {
  const count = mock<() => Promise<string>>()
    .mockResolvedValueOnce('nine beds')
    .mockResolvedValue('ten beds');

  const Beds = (): ReactNode => useQuery({ queryKey: ['beds'], queryFn: count }).data;
  const rendered = render(<Beds />, { nixie: buildStubNixie({}).nixie });

  await rendered.findByText('nine beds');

  reconnectBrowser();

  await expect(rendered.findByText('ten beds')).resolves.toBeVisible();
});
