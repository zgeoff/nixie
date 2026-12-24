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
    'code.read-imported': { hasImported: false },
    'code.forget': { kind: 'forgotten', files: 1, erasedEvents: 3, erasedResults: 1 },
  });

  const gardenModule: WebModule = {
    name: 'garden',
    describeFile: () => Promise.resolve({ label: 'From the garden', to: '/garden' }),
  };

  return {
    updateValue: stub.updateValue,
    calls: stub.calls,
    rendered: renderWithRouter(<FilesPage />, {
      nixie: stub.nixie,
      modules: [gardenModule, filesModule],
    }),
  };
}

test('it says where a file came from, with a line from each module that can say', async () => {
  const ctx = setupTest();

  const row = await ctx.rendered.findByRole('listitem', { name: 'plan.csv' });

  await ctx.rendered.findByRole('link', { name: 'From the garden' });
  await ctx.rendered.findByText(/A code run wrote it/u);

  expect(row).toHaveTextContent('From the garden · A code run wrote it');
});

test('it says that the whole code run goes before you forget its file, then forgets the run', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  const forget = await ctx.rendered.findByRole('button', { name: 'Forget' });

  await user.click(forget);
  await ctx.rendered.findByText(/nixie forgets the whole run/u);
  await user.click(ctx.rendered.getByRole('button', { name: 'Forget for good' }));

  const changes = ctx.calls.filter((call) => call.clientActionID !== undefined);

  expect(changes).toStrictEqual([
    { operation: 'code.forget', input: { run: 'run-1' }, clientActionID: expect.any(String) },
  ]);
});

test('it says that the program and the captions stay when a forget takes a whole code run', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  const forget = await ctx.rendered.findByRole('button', { name: 'Forget' });

  await user.click(forget);

  const dialog = await ctx.rendered.findByRole('group', { name: 'Forget this file' });

  expect(dialog).toHaveTextContent(
    "nixie erases its name and its bytes. The program stays in nixie's own record of the conversation, and the caption of each file it sent stays too. Other text that repeats it stays,",
  );
});

test('it says nothing of a program or a caption when a forget takes an upload', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('files.list', {
    files: [
      {
        file: 'file-2',
        name: 'fence.png',
        mediaType: 'image/png',
        bytes: 2048,
        durationMs: null,
        savedAtMs: 0,
        feature: 'threads',
        threadID: 'conversation',
        madeWith: { type: 'threads.message', id: 'message-1' },
      },
    ],
    next: null,
  });

  const forget = await ctx.rendered.findByRole('button', { name: 'Forget' });

  await user.click(forget);

  const dialog = await ctx.rendered.findByRole('group', { name: 'Forget this file' });

  expect(dialog).toHaveTextContent(
    'nixie erases its name and its bytes. Other text that repeats it stays,',
  );
});

test('it says when a forget may have left a quote of the file behind', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('code.forget', {
    kind: 'forgotten',
    files: 1,
    erasedEvents: 3,
    erasedResults: 1,
    mayLeaveQuotes: true,
  });

  const forget = await ctx.rendered.findByRole('button', { name: 'Forget' });

  await user.click(forget);
  await ctx.rendered.findByText(/nixie forgets the whole run/u);
  await user.click(ctx.rendered.getByRole('button', { name: 'Forget for good' }));

  const status = await ctx.rendered.findByRole('status');

  expect(status).toHaveTextContent(DAMAGED_MAY_LEAVE_QUOTES_TEXT);
});
