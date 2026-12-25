import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { HealthPage } from './health-page.tsx';

function setupTest(report: OutputOf<'health.read'>) {
  const stub = buildStubNixie({ 'health.read': report });
  const page = renderWithRouter(<HealthPage />, { nixie: stub.nixie });

  return {
    stub,
    page,
    user: userEvent.setup(),

    // the name of each part in the list with its text beside it
    readLines: (name: string) =>
      [...page.getByLabelText(name, { selector: 'dl' }).querySelectorAll('dt')].map((term) => [
        term.textContent,
        term.nextElementSibling?.textContent,
      ]),
  };
}

test('it draws the note of each part under its name, and nothing of a part that has none', async () => {
  const ctx = setupTest({
    status: 'ready',
    parts: [
      { part: 'store', isReady: true },
      { part: 'backups', isReady: true, note: 'Last good backup: 4 Mar 2031, 11:12.' },
      { part: 'models', isReady: true, note: 'The orchard plan: signed in.' },
      { part: 'greenhouse', isReady: true, note: 'the vents are shut' },
    ],
  });

  await ctx.page.findByText('Last good backup: 4 Mar 2031, 11:12.');

  expect({
    lines: ctx.readLines('Health'),
    headings: ctx.page.getAllByRole('heading').map((heading) => heading.textContent),
  }).toStrictEqual({
    lines: [
      ['Backups', 'Last good backup: 4 Mar 2031, 11:12.'],
      ['Models', 'The orchard plan: signed in.'],
      ['Greenhouse', 'The vents are shut'],
    ],
    headings: ['Health'],
  });
});

test('it names each part that is not ready with its reason, apart from the notes', async () => {
  const ctx = setupTest({
    status: 'degraded',
    parts: [
      { part: 'store', isReady: true },
      { part: 'disk', isReady: false, reason: 'the volume that holds nixie.db is 93% full' },
      {
        part: 'backups',
        isReady: false,
        reason: 'no backup was received for two intervals. No backup has reached storage yet.',
      },
      { part: 'models', isReady: true, note: 'No plan is signed in.' },
    ],
  });

  await ctx.page.findByRole('heading', { name: 'Not ready' });

  expect({ notes: ctx.readLines('Health'), failing: ctx.readLines('Not ready') }).toStrictEqual({
    notes: [['Models', 'No plan is signed in.']],
    failing: [
      ['Disk', 'The volume that holds nixie.db is 93% full'],
      ['Backups', 'No backup was received for two intervals. No backup has reached storage yet.'],
    ],
  });
});

test('it asks you to reload when the read fails', async () => {
  const ctx = setupTest({ status: 'ready', parts: [] });

  ctx.stub.loseAnswer('health.read');

  const alert = await ctx.page.findByRole('alert');

  expect(alert.textContent).toBe('The health did not load. Reload to try again.');
});

test('it says that it reads the health until nixie answers', async () => {
  const ctx = setupTest({ status: 'ready', parts: [] });
  const gate = ctx.stub.hold('health.read');

  const waiting = await ctx.page.findByText('Reading the health…');

  gate.resolve();

  expect(waiting).toBeInTheDocument();
});
