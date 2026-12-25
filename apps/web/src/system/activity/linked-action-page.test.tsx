import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { LinkedActionPage } from './linked-action-page.tsx';

function setupTest() {
  return buildStubNixie({
    'kernel.actors': [],
    'kernel.activity': {
      records: [
        buildMockActionRecord({
          id: 'action-1',
          summary: { sentence: 'Run a program', fields: [] },
        }),
      ],
      nextAfterSeq: 1,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
    'kernel.result': {
      result: { kind: 'done', actionID: 'action-1', value: { stdout: 'nine\nten' } },
      input: { kind: 'present', value: { program: 'a = 9' } },
      card: null,
    },
  });
}

test('it shows the one action a link names, already open, above a link to the whole list', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<LinkedActionPage actionID="action-1" />, { nixie: ctx.nixie });

  const result = await rendered.findByRole('region', { name: 'Result' });

  expect({
    result: result.querySelector('pre')?.textContent,
    rows: rendered.getAllByRole('listitem').length,
    asked: ctx.calls
      .filter((call) => call.operation === 'kernel.activity')
      .map((call) => call.input),
    link: rendered.getByRole('link', { name: 'Show everything nixie did' }).getAttribute('href'),
  }).toStrictEqual({
    result: 'nine\nten',
    rows: 1,
    asked: [{ actionID: 'action-1' }],
    link: '/activity',
  });
});

test('it says that nixie has no record of an action that a link names', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.activity', {
    records: [],
    nextAfterSeq: 1,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  });

  const rendered = renderWithRouter(<LinkedActionPage actionID="action-9" />, { nixie: ctx.nixie });

  const status = await rendered.findByRole('status');

  expect({ status: status.textContent, rows: rendered.queryAllByRole('listitem') }).toStrictEqual({
    status: 'nixie has no record of this action.',
    rows: [],
  });
});
