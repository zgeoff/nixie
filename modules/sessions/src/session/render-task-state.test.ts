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
        { actionID: 'a-done', tool: 'mail.send', status: 'done' },
        { actionID: 'a-unknown', tool: 'mail.archive', status: 'unknown' },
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
      '- action a-done (mail.send): done',
      '- action a-unknown (mail.archive): unknown: it may or may not have happened, so do not report it as done and do not repeat it',
    ].join('\n'),
  );
});

test('#renderTaskState renders nothing for a task with no proposal and no action', () => {
  expect(renderTaskState({ proposals: [], actions: [] }, null)).toBeNull();
});
