import { expect, test } from 'bun:test';
import { renderToString } from 'react-dom/server';
import { ApprovalCode } from './approval-code';

function setupTest() {
  return {
    // server markup puts a marker between 2 adjacent text nodes, which the page never shows
    render: (
      skills: string[],
      files: { path: string; source: 'file' | 'note' | 'image' | 'page' }[],
    ) =>
      renderToString(
        <ApprovalCode
          code={{
            runsIn: 'A new sandbox, gone after the run',
            network: 'None',
            credentials: 'None',
            skills,
            files,
          }}
        />,
      ).replaceAll('<!-- -->', ''),
  };
}

test('it shows where the code runs, its network and its credentials', () => {
  const ctx = setupTest();
  const markup = ctx.render([], []);

  expect(markup).toContain('Runs in: A new sandbox, gone after the run');
  expect(markup).toContain('Network: None');
  expect(markup).toContain('Credentials: None');
});

test('it lists each skill by name as read-only and each input file by path and source', () => {
  const ctx = setupTest();

  const markup = ctx.render(
    ['charts', 'tables'],
    [
      { path: 'data/orders.csv', source: 'note' },
      { path: 'logo.png', source: 'image' },
    ],
  );

  expect(markup).toContain('Skills, read-only: charts, tables');
  expect(markup).toContain('data/orders.csv (note)');
  expect(markup).toContain('logo.png (image)');
});

test('it says so when the run reads no skill and gets no file', () => {
  const ctx = setupTest();
  const markup = ctx.render([], []);

  expect(markup).toContain('Skills, read-only: None');
  expect(markup).toContain('Input files: None');
});
