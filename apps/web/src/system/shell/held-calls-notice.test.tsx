import { expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { HeldCallsNotice } from './held-calls-notice.tsx';

test('it counts a question you put off only from the moment it returns, with no new read of nixie', async () => {
  const timer = buildStubTimer();

  const stub = buildStubNixie({
    'kernel.questions': [
      buildMockQuestion({ id: 'question-1' }),
      buildMockQuestion({ id: 'question-2', laterUntilMs: 90_000 }),
    ],
  });

  const rendered = renderWithRouter(<HeldCallsNotice />, {
    nixie: { ...stub.nixie, now: timer.now, startTimer: timer.startTimer },
  });

  await rendered.findByText(/^1 action waits/u);

  act(() => {
    timer.advance(89_999);
  });

  const early = rendered.getByRole('status').textContent;

  act(() => {
    timer.advance(1);
  });

  expect({
    early,
    now: rendered.getByRole('status').textContent,
    reads: stub.calls.length,
  }).toStrictEqual({
    early: '1 action waits for your approval. Answer in Approvals',
    now: '2 actions wait for your approval. Answer in Approvals',
    reads: 1,
  });
});
