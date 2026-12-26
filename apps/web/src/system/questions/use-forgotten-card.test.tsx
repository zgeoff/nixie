import { expect, test } from 'bun:test';
import type { ReactNode } from 'react';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import { formatQuestionReason } from './format-question-reason.ts';
import type { Question } from './types.ts';
import { useForgottenCard } from './use-forgotten-card.ts';

function setupTest() {
  const stub = buildStubNixie({});

  return {
    stub,

    // the reason that an ended card of the question shows
    renderReason: (question: Question) => {
      const Reason = (): ReactNode => (
        <p>{formatQuestionReason(useForgottenCard(question, true).kept.reason)}</p>
      );

      return render(<Reason />, { nixie: stub.nixie });
    },
  };
}

test('it gives the reason that nixie still keeps for an ended card that nixie could never draw', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('kernel.questions', [
    buildMockQuestion({
      description: { kind: 'failed' },
      reason: {
        kind: 'ruling',
        reason: { text: 'the reason was erased', credits: [] },
        sendID: null,
      },
    }),
  ]);

  const rendered = ctx.renderReason(
    buildMockQuestion({
      description: { kind: 'failed' },
      reason: {
        kind: 'ruling',
        reason: { text: 'the tomato bed waits for you', credits: [] },
        sendID: null,
      },
    }),
  );

  await expect(rendered.findByText(/the reason was erased/u)).resolves.toBeInTheDocument();
});
