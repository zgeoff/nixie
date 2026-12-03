import { expect, test } from 'bun:test';
import { render } from '../test-utils/render';
import { ApprovalCode } from './approval-code';

test('it shows where the code runs, its network and its credentials', () => {
  const rendered = render(
    <ApprovalCode
      code={{
        runsIn: 'A new sandbox, gone after the run',
        network: 'none',
        credentials: 'none',
        skillsAccess: 'read-only',
        skills: [],
        files: [],
      }}
    />,
  );

  expect(
    [
      rendered.getByText('Runs in: A new sandbox, gone after the run'),
      rendered.getByText('Network: none'),
      rendered.getByText('Credentials: none'),
    ].map((line) => line.textContent),
  ).toStrictEqual([
    'Runs in: A new sandbox, gone after the run',
    'Network: none',
    'Credentials: none',
  ]);
});

test('it lists each skill by name with the access the server names', () => {
  const rendered = render(
    <ApprovalCode
      code={{
        runsIn: 'A new sandbox, gone after the run',
        network: 'none',
        credentials: 'none',
        skillsAccess: 'copied in, editable',
        skills: ['charts', 'tables'],
        files: [],
      }}
    />,
  );

  expect(rendered.getByText('Skills (copied in, editable): charts, tables')).toBeDefined();
});

test.each([
  ['file', 'data/orders.csv (file)'],
  ['note', 'data/orders.csv (note)'],
  ['image', 'data/orders.csv (image)'],
  ['page', 'data/orders.csv (page)'],
] as const)('it lists an input file from a %s by its path and source', (source, text) => {
  const rendered = render(
    <ApprovalCode
      code={{
        runsIn: 'A new sandbox, gone after the run',
        network: 'none',
        credentials: 'none',
        skillsAccess: 'read-only',
        skills: [],
        files: [{ path: 'data/orders.csv', source }],
      }}
    />,
  );

  expect(rendered.getByRole('list', { name: 'Input files' }).textContent).toBe(text);
});

test('it says so when the run reads no skill and gets no file', () => {
  const rendered = render(
    <ApprovalCode
      code={{
        runsIn: 'A new sandbox, gone after the run',
        network: 'none',
        credentials: 'none',
        skillsAccess: 'copied in, editable',
        skills: [],
        files: [],
      }}
    />,
  );

  expect(rendered.getByText('Skills (copied in, editable): None')).toBeDefined();
  expect(rendered.getByText('Input files: None')).toBeDefined();
});
