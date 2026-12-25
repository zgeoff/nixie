import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { InstructionsPage } from './instructions-page.tsx';

test('it shows the persona first, then each prompt in the order nixie lists them', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.versions': { versions: [] },
    'instructions.read': { prompt: 'persona', version: null, text: '' },
    'instructions.list': {
      prompts: [
        { prompt: 'session', version: null, isHere: true, isUsed: true, safety: 'built-in' },
        { prompt: 'compaction', version: null, isHere: true, isUsed: true, safety: 'built-in' },
      ],
    },
  });

  const rendered = renderWithRouter(<InstructionsPage />, { nixie: stub.nixie });

  await rendered.findByRole('heading', { name: 'Summaries' });

  expect(
    rendered.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
  ).toStrictEqual(['Persona', 'The conversation', 'Summaries']);
});

test('it reads the prompts again when you press Load them again', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'instructions.versions': { versions: [] },
    'instructions.read': { prompt: 'persona', version: null, text: '' },
  });

  const user = userEvent.setup();
  const rendered = renderWithRouter(<InstructionsPage />, { nixie: stub.nixie });

  const again = await rendered.findByRole('button', { name: 'Load them again' });

  stub.updateValue('instructions.list', {
    prompts: [{ prompt: 'task', version: null, isHere: true, isUsed: true, safety: 'built-in' }],
  });

  await user.click(again);

  const heading = await rendered.findByRole('heading', { name: 'Tasks' });

  expect(heading).toBeInTheDocument();
});
