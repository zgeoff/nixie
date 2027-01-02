import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { waitFor } from '@zgeoff/testing';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { PlatformIssuesNotice } from './platform-issues-notice.tsx';

function setupTest(issues: OutputOf<'health.read'>['issues']) {
  const stub = buildStubNixie({ 'health.read': { status: 'ready', parts: [], issues } });
  const page = renderWithRouter(<PlatformIssuesNotice />, { nixie: stub.nixie });

  return { stub, page };
}

test('it lists each open issue as a link to the page that fixes it', async () => {
  const ctx = setupTest([
    {
      issueID: 'hli-1',
      part: 'google',
      text: 'The Google account gac_1 needs a new sign-in.',
      page: '/google',
      openedAtMs: 1,
    },
    {
      issueID: 'hli-2',
      part: 'turns',
      text: "A thread's turn failed and stopped.",
      page: '/threads/orchard',
      openedAtMs: 2,
    },
  ]);

  await ctx.page.findByRole('list', { name: 'Platform issues' });

  const links = ctx.page
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);

  expect(links).toStrictEqual([
    ['The Google account gac_1 needs a new sign-in.', '/google'],
    ["A thread's turn failed and stopped.", '/threads/orchard'],
  ]);
});

test('it draws nothing while no issue is open', async () => {
  const ctx = setupTest([]);

  await waitFor(() => {
    expect(ctx.stub.calls.map((call) => call.operation)).toContain('health.read');
  });

  expect(ctx.page.queryByRole('status')).toBeNull();
});
