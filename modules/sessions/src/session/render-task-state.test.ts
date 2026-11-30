import { expect, test } from 'bun:test';
import { renderTaskState } from './render-task-state';

test('#renderTaskState renders a pending proposal, an approved one, a done action and an unknown one', () => {
  const body = renderTaskState(
    {
      proposals: [
        { shortID: 'k7f2', family: 'action', state: 'pending' },
        { shortID: 'm3q9', family: 'action', state: 'approved' },
      ],
      actions: [
        { id: 'p4t8', tool: 'mail.send', status: 'done' },
        { id: 'w2n6', tool: 'mail.archive', status: 'unknown' },
      ],
    },
    'Rowan',
  );

  expect(body).toStrictEqual(
    [
      'This is where the task stands in nixie’s records, which a summary may have lost.',
      'Proposals:',
      '- proposal k7f2 (action): still waiting for Rowan’s answer, so do not act as if it were approved',
      '- proposal m3q9 (action): approved by Rowan',
      'Actions:',
      '- action p4t8 (mail.send): done',
      '- action w2n6 (mail.archive): unknown: it may or may not have happened, so do not report it as done and do not repeat it',
    ].join('\n'),
  );
});

test('#renderTaskState renders each answer the owner left a proposal with', () => {
  const body = renderTaskState(
    {
      proposals: [
        { shortID: 'a1b2', family: 'action', state: 'declined' },
        { shortID: 'c3d4', family: 'action', state: 'lapsed' },
        { shortID: 'e5f6', family: 'action', state: 'withdrawn' },
      ],
      actions: [],
    },
    'Rowan',
  );

  expect(body?.split('\n').slice(2)).toStrictEqual([
    '- proposal a1b2 (action): declined by Rowan, so do not act on it',
    '- proposal c3d4 (action): lapsed with no answer, so do not act on it',
    '- proposal e5f6 (action): withdrawn, so do not act on it',
  ]);
});

test('#renderTaskState renders nothing for a task with no proposal and no action', () => {
  expect(renderTaskState({ proposals: [], actions: [] }, 'Rowan')).toBeNull();
});
