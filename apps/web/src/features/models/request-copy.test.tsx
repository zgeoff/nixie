import { expect, mock, onTestFinished, spyOn, test } from 'bun:test';
import type { NixieClient, OpenedFile } from '@heynixie/contract';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ModelRequestProps } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { RequestCopy } from './request-copy.tsx';

type RequestShown = Pick<ModelRequestProps, 'requestID' | 'atMs'>;

function setupTest() {
  const stub = buildStubNixie({});
  const openFile = mock<NixieClient['openFile']>();
  const click = spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue(undefined);

  onTestFinished(() => {
    click.mockRestore();
  });

  return {
    ...stub,
    openFile,
    click,
    open: (request: RequestShown) =>
      render(<RequestCopy {...request} threadID="conversation" />, {
        nixie: { ...stub.nixie, client: { ...stub.nixie.client, openFile } },
      }),
  };
}

test('it downloads the copy that nixie kept of a request', async () => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('models.read-copies', [{ requestID: 'request-1', atMs: 105, bytes: 5 }]);
  ctx.openFile.mockResolvedValue({ kind: 'opened', file: new File(['seeds'], 'request-1.json') });

  const rendered = ctx.open({ requestID: 'request-1', atMs: 100 });

  const button = await rendered.findByRole('button', { name: 'Download the copy of this request' });

  await user.click(button);

  await waitFor(() => {
    expect(ctx.click).toHaveBeenCalledTimes(1);
  });

  expect(ctx.click.mock.contexts).toStrictEqual([
    expect.objectContaining({ download: 'request-1.json', href: expect.stringMatching(/^blob:/u) }),
  ]);

  expect(ctx.openFile.mock.calls).toStrictEqual([['request-1', { download: 'request-copies' }]]);
});

test('it draws nothing for a request of which nixie kept no copy', async () => {
  const ctx = setupTest();

  ctx.updateValue('models.read-copies', [{ requestID: 'request-2', atMs: 205, bytes: 5 }]);

  const rendered = ctx.open({ requestID: 'request-1', atMs: 100 });

  await waitFor(() => {
    expect(ctx.calls).toHaveLength(1);
  });

  expect(rendered.queryByRole('button')).not.toBeInTheDocument();
});

test('it reads back past the newest copies to the copy of an older request', async () => {
  const ctx = setupTest();

  const newest = Array.from({ length: 200 }, (_, index) => ({
    requestID: `newer-${index}`,
    atMs: 9000 - index,
    bytes: 5,
  }));

  ctx.updateValueByInput('models.read-copies', (input) =>
    pickField(input, 'untilMs') === undefined
      ? newest
      : [{ requestID: 'request-1', atMs: 105, bytes: 5 }],
  );

  const rendered = ctx.open({ requestID: 'request-1', atMs: 100 });

  const button = await rendered.findByRole('button', { name: 'Download the copy of this request' });

  expect(button).toBeEnabled();

  expect(ctx.calls.map((call) => call.input)).toStrictEqual([
    { threadID: 'conversation' },
    { threadID: 'conversation', untilMs: 8801 },
  ]);
});

test.each<[string, () => Promise<OpenedFile>, string]>([
  ['is gone', () => Promise.resolve({ kind: 'missing' }), "nixie can't open this copy."],
  [
    'is refused',
    () => Promise.resolve({ kind: 'refused', result: null }),
    "nixie can't open this copy.",
  ],
  [
    'loses its connection',
    () => Promise.reject(new Error('the network dropped')),
    'The copy did not download.',
  ],
])('it says so when a copy %s', async (_case, answer, sentence) => {
  const user = userEvent.setup();
  const ctx = setupTest();

  ctx.updateValue('models.read-copies', [{ requestID: 'request-1', atMs: 105, bytes: 5 }]);
  ctx.openFile.mockImplementation(answer);

  const rendered = ctx.open({ requestID: 'request-1', atMs: 100 });

  const button = await rendered.findByRole('button', { name: 'Download the copy of this request' });

  await user.click(button);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(sentence);
  expect(ctx.click).not.toHaveBeenCalled();
});
