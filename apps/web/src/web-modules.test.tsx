import { expect, test } from 'bun:test';
import { readOperationNames } from '@heynixie/contract/test-utils';
import { BACKUPS_KEEP_FORGOTTEN_TEXT } from './system/forget/constants.ts';
import { QuestionCard } from './system/questions/question-card.tsx';
import { buildMockQuestion } from './system/test-utils/build-mock-question.ts';
import { buildStubNixie } from './system/test-utils/build-stub-nixie.ts';
import { render } from './system/test-utils/render.tsx';
import { webModules } from './web-modules.ts';

test('it lists every operation that erases your text, so its card says older backups keep it', async () => {
  const names = await readOperationNames();

  const listed = new Set<string>(webModules.flatMap((module) => module.erasingOperations ?? []));

  // the first name erases your text too, and the kernel's own forget belongs to no feature
  const missing = ['tasks.forget-job', ...names.filter((name) => name.endsWith('.forget'))]
    .filter((name) => name !== 'kernel.forget' && !listed.has(name))
    .map(
      (name) =>
        `add ${name} to erasingOperations in the web module of its feature, under apps/web/src/features/`,
    );

  expect(missing).toStrictEqual([]);
});

test('it says older backups keep a note on the card that forgets it', () => {
  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({ operation: 'notebook.forget' })}
    />,
    { nixie: buildStubNixie({ 'kernel.actors': [] }).nixie, modules: webModules },
  );

  expect(rendered.getByText(BACKUPS_KEEP_FORGOTTEN_TEXT)).toBeInTheDocument();
});

test('it says nothing of backups on the card that retires a note', () => {
  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({ operation: 'notebook.retire' })}
    />,
    { nixie: buildStubNixie({ 'kernel.actors': [] }).nixie, modules: webModules },
  );

  expect(rendered.queryByText(BACKUPS_KEEP_FORGOTTEN_TEXT)).not.toBeInTheDocument();
});

test('it says nothing of backups when approving a forget changes nothing', () => {
  const rendered = render(
    <QuestionCard
      areNamesSettled
      onSettled={() => {}}
      outcome={null}
      question={buildMockQuestion({
        operation: 'notebook.forget',
        description: {
          kind: 'drawn',
          value: { sentence: 'Forget a note', fields: [], approvingChangesNothing: true },
          version: 'version-1',
        },
      })}
    />,
    { nixie: buildStubNixie({ 'kernel.actors': [] }).nixie, modules: webModules },
  );

  expect(rendered.queryByText(BACKUPS_KEEP_FORGOTTEN_TEXT)).not.toBeInTheDocument();
});
