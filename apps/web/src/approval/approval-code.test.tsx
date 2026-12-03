import { expect, test } from 'bun:test';
import { render, screen } from '@testing-library/react';
import { ApprovalCode } from './approval-code';

function setupTest() {
  return {
    show: (
      skills: string[],
      files: { path: string; source: 'file' | 'note' | 'image' | 'page' }[],
    ) =>
      render(
        <ApprovalCode
          code={{
            runsIn: 'A new sandbox, gone after the run',
            network: 'none',
            credentials: 'none',
            skillsAccess: 'read-only',
            skills,
            files,
          }}
        />,
      ),
  };
}

test('it shows where the code runs, its network and its credentials', () => {
  const ctx = setupTest();

  ctx.show([], []);

  expect(
    [
      screen.getByText('Runs in: A new sandbox, gone after the run'),
      screen.getByText('Network: none'),
      screen.getByText('Credentials: none'),
    ].map((line) => line.textContent),
  ).toStrictEqual([
    'Runs in: A new sandbox, gone after the run',
    'Network: none',
    'Credentials: none',
  ]);
});

test('it lists each skill by name with how it is read', () => {
  const ctx = setupTest();

  ctx.show(['charts', 'tables'], []);

  expect(screen.getByText('Skills (read-only): charts, tables')).toBeDefined();
});

test.each([
  ['file', 'data/orders.csv (file)'],
  ['note', 'data/orders.csv (note)'],
  ['image', 'data/orders.csv (image)'],
  ['page', 'data/orders.csv (page)'],
] as const)('it lists an input file from a %s by its path and source', (source, text) => {
  const ctx = setupTest();

  ctx.show([], [{ path: 'data/orders.csv', source }]);

  expect(screen.getByRole('list', { name: 'Input files' }).textContent).toBe(text);
});

test('it says so when the run reads no skill and gets no file', () => {
  const ctx = setupTest();

  ctx.show([], []);

  expect(screen.getByText('Skills (read-only): None')).toBeDefined();
  expect(screen.getByText('Input files: None')).toBeDefined();
});
