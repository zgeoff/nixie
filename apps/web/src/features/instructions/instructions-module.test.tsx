import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import { QuestionCard } from '../../system/questions/question-card.tsx';
import type { QuestionField } from '../../system/questions/types.ts';
import { buildMockQuestion } from '../../system/test-utils/build-mock-question.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { render } from '../../system/test-utils/render.tsx';
import { instructionsModule } from './instructions-module.tsx';

function setupTest() {
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.result': {
      result: null,
      input: {
        kind: 'present',
        value: { prompt: 'session', part: '_template', version: null, body: 'All of it.' },
      },
      card: null,
    },
  });

  return {
    timer,
    updateValue: stub.updateValue,
    updateResult: stub.updateResult,
    user: userEvent.setup(),
    readPreviews: () =>
      stub.calls
        .filter((call) => call.operation === 'instructions.preview')
        .map((call) => call.input),

    // the card of a proposed layout, with what it says besides the layout
    renderLayoutCard: (others: readonly QuestionField[]) =>
      render(
        <QuestionCard
          areNamesSettled
          onSettled={() => {}}
          outcome={null}
          question={buildMockQuestion({
            operation: 'instructions.edit',
            choices: [{ choice: 'approve', label: 'Approve', takesEdits: true }],
            description: {
              kind: 'drawn',
              value: {
                sentence: 'Change the layout of the prompt of the conversation',
                fields: [
                  {
                    label: 'New text',
                    value: 'All of it.',
                    edit: { path: ['body'], kind: 'text' },
                  },
                  ...others,
                ],
              },
              version: 'version-1',
            },
          })}
        />,
        {
          modules: [instructionsModule],
          nixie: { ...stub.nixie, startTimer: timer.startTimer },
        },
      ),
  };
}

test('it takes no approval of a layout you changed until it knows what became of the safety part', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderLayoutCard([]);

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'New text' }), ' Bye.');

  expect(rendered.container).toHaveTextContent('nixie is checking your change…');
  expect(rendered.getByRole('button', { name: 'Approve' })).toBeDisabled();
});

test('it says that the layout you changed on the card leaves out the safety part', async () => {
  const ctx = setupTest();

  ctx.updateValue('instructions.preview', { safety: 'The prompt leaves out the safety part.' });

  const rendered = ctx.renderLayoutCard([]);

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'New text' }), ' Bye.');

  ctx.timer.advance(300);

  await expect(
    rendered.findByText('The prompt leaves out the safety part.'),
  ).resolves.toBeInTheDocument();

  expect(rendered.getByRole('button', { name: 'Approve' })).toBeEnabled();

  expect(ctx.readPreviews()).toStrictEqual([
    { prompt: 'session', part: '_template', version: null, body: 'All of it. Bye.' },
  ]);
});

test('it drops the line on the safety part once your layout holds that part again', async () => {
  const ctx = setupTest();

  ctx.updateValue('instructions.preview', { safety: null });

  const rendered = ctx.renderLayoutCard([
    { label: 'Safety', value: 'The prompt leaves out the safety part.' },
  ]);

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'New text' }), ' And be safe.');

  ctx.timer.advance(300);

  await waitFor(() => {
    expect(rendered.getByRole('button', { name: 'Approve' })).toBeEnabled();
  });

  expect(rendered.container).not.toHaveTextContent('Safety');
});

test('it says so when it could not check your change, and takes no approval of it', async () => {
  const ctx = setupTest();

  ctx.updateResult('instructions.preview', { kind: 'invalid', issues: [] });

  const rendered = ctx.renderLayoutCard([]);

  await ctx.user.click(rendered.getByRole('button', { name: 'Edit' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'New text' }), ' Bye.');

  ctx.timer.advance(300);

  await expect(rendered.findByRole('alert')).resolves.toBeInTheDocument();

  expect(rendered.container).toHaveTextContent('Not checked');
  expect(rendered.getByRole('button', { name: 'Approve' })).toBeDisabled();
});
