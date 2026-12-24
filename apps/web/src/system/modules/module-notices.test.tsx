import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../test-utils/render-with-router.tsx';
import { ModuleNotices } from './module-notices.tsx';
import { NoticeOrderContext } from './notice-order-context.ts';

test('it keeps the line of every other module when one throws', async () => {
  const logged = spyOn(console, 'error').mockImplementation(() => {});

  onTestFinished(() => {
    logged.mockRestore();
  });

  const rendered = renderWithRouter(<ModuleNotices />, {
    nixie: buildStubNixie({}).nixie,
    modules: [
      { name: 'weather' },
      {
        name: 'shed',
        Notice: () => {
          throw new Error('the hose came off');
        },
      },
      { name: 'garden', Notice: () => <p>The beds are dry.</p> },
    ],
  });

  await rendered.findByText('The beds are dry.');

  expect(rendered.container).toHaveTextContent(/^The beds are dry\.$/u);
});

test('it shows the line of the backups above the one of the tasks when the app names them so', async () => {
  const rendered = renderWithRouter(
    <NoticeOrderContext value={['backups', 'tasks']}>
      <ModuleNotices />
    </NoticeOrderContext>,
    {
      nixie: buildStubNixie({}).nixie,
      modules: [
        { name: 'garden', Notice: () => <p>The beds are dry.</p> },
        { name: 'tasks', Notice: () => <p>A task was cut.</p> },
        { name: 'backups', Notice: () => <p>Restore it first.</p> },
      ],
    },
  );

  await rendered.findByText('Restore it first.');

  expect(rendered.container).toHaveTextContent(
    /^Restore it first\.A task was cut\.The beds are dry\.$/u,
  );
});
