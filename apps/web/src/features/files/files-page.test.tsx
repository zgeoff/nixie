import { expect, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import type { WebModule } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { filesModule } from './files-module.ts';
import { FilesPage } from './files-page.tsx';

function setupTest() {
  const stub = buildStubNixie({
    'files.list': {
      files: [
        {
          file: 'file-1',
          name: 'plan.csv',
          mediaType: 'text/csv',
          bytes: 2048,
          durationMs: null,
          savedAtMs: 0,
          feature: 'code',
          threadID: 'conversation',
          madeWith: { type: 'code.run', id: 'run-1' },
        },
      ],
      next: null,
    },
    'kernel.forget': {
      erasedEvents: 3,
      erasedResults: 1,
      withdrawnQuestions: 0,
      abandonedSends: 0,
    },
  });

  const gardenModule: WebModule<string> = {
    name: 'garden',
    describeFile: () => Promise.resolve({ label: 'From the garden', to: '/garden' }),
    markFiles: () => Promise.resolve(new Map([['file-1', 'Sent to you']])),
  };

  const shedModule: WebModule<string> = {
    name: 'shed',
    describeFile: () => Promise.resolve({ label: 'It hangs in the shed' }),
    AfterForget: () => <p>The shed keeps a copy for a week.</p>,
  };

  return {
    updateValue: stub.updateValue,
    calls: stub.calls,
    rendered: renderWithRouter(<FilesPage />, {
      nixie: stub.nixie,
      modules: [gardenModule, filesModule, shedModule],
    }),
  };
}

test('it says where a file came from, with a line from each module that can say', async () => {
  const ctx = setupTest();

  const row = await ctx.rendered.findByRole('listitem', { name: 'plan.csv' });

  await ctx.rendered.findByRole('link', { name: 'From the garden' });
  await ctx.rendered.findByText(/It hangs in the shed/u);

  expect(row).toHaveTextContent('From the garden · It hangs in the shed');
});

test('it forgets the file alone when no page owns what made it', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  const forget = await ctx.rendered.findByRole('button', { name: 'Forget' });

  await user.click(forget);
  await ctx.rendered.findByText('Each message in which nixie sent it goes too.');
  await user.click(ctx.rendered.getByRole('button', { name: 'Forget for good' }));

  const changes = ctx.calls.filter((call) => call.clientActionID !== undefined);

  expect(changes).toStrictEqual([
    {
      operation: 'kernel.forget',
      input: { subject: { type: 'files.file', id: 'file-1' } },
      clientActionID: expect.any(String),
    },
  ]);
});

test("it shows each module's line once a file is forgotten, and not before", async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  const forget = await ctx.rendered.findByRole('button', { name: 'Forget' });

  await user.click(forget);
  await ctx.rendered.findByText('Each message in which nixie sent it goes too.');

  const early = ctx.rendered.queryByText('The shed keeps a copy for a week.');

  await user.click(ctx.rendered.getByRole('button', { name: 'Forget for good' }));

  const line = await ctx.rendered.findByText('The shed keeps a copy for a week.');

  expect(early).toBeNull();
  expect(line).toBeInTheDocument();
});

test('it shows the mark that a module puts on a file', async () => {
  const ctx = setupTest();

  const row = await ctx.rendered.findByRole('listitem', { name: 'plan.csv' });

  await ctx.rendered.findByText('Sent to you');

  expect(row).toHaveTextContent('Sent to you');
});

test('it says when a forget may have left a quote of the file behind', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('kernel.forget', {
    erasedEvents: 3,
    erasedResults: 1,
    withdrawnQuestions: 0,
    abandonedSends: 0,
    mayLeaveQuotes: true,
  });

  const forget = await ctx.rendered.findByRole('button', { name: 'Forget' });

  await user.click(forget);
  await ctx.rendered.findByText('Each message in which nixie sent it goes too.');
  await user.click(ctx.rendered.getByRole('button', { name: 'Forget for good' }));

  const status = await ctx.rendered.findByRole('status');

  expect(status).toHaveTextContent(DAMAGED_MAY_LEAVE_QUOTES_TEXT);
});
