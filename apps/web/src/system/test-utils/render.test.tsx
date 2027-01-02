import { expect, test } from 'bun:test';
import { QuestionCard } from '../questions/question-card.tsx';
import { buildMockQuestion } from './build-mock-question.ts';
import { buildStubNixie } from './build-stub-nixie.ts';
import { render } from './render.tsx';

test('it gives a page the modules, and the answers of the stand-in nixie', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [{ id: 'actor-assistant', role: 'assistant', label: 'the gardener' }],
  });

  const rendered = render(
    <QuestionCard
      areNamesSettled={false}
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({ cause: [{ type: 'garden.bed', id: 'bed-1' }] })}
    />,
    {
      nixie: stub.nixie,
      modules: [
        {
          name: 'garden',
          subjects: { types: ['garden.bed'], name: () => Promise.resolve('the tomato bed') },
        },
      ],
    },
  );

  const asker = await rendered.findByText(/The gardener/u);
  const cause = await rendered.findByText('the tomato bed');

  expect(asker).toBeVisible();
  expect(asker.closest('details')).toBeNull();
  expect(cause.closest('li')).toBeInTheDocument();
  expect(cause.closest('details')).toHaveTextContent('Technical details');
});
