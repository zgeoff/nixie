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

// The code tool declares one access today, read-only, and the server sends it as text. The second
// row is a value the tool does not declare, so a label fixed in the component fails one row.
test.each(['read-only', 'shown as the server names it'])(
  'it lists each skill by name under the access %p that the server names',
  (skillsAccess) => {
    const rendered = render(
      <ApprovalCode
        code={{
          runsIn: 'A new sandbox, gone after the run',
          network: 'none',
          credentials: 'none',
          skillsAccess,
          skills: ['charts', 'tables'],
          files: [],
        }}
      />,
    );

    expect(rendered.getByText(`Skills (${skillsAccess}): charts, tables`).textContent).toBe(
      `Skills (${skillsAccess}): charts, tables`,
    );
  },
);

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
        skillsAccess: 'read-only',
        skills: [],
        files: [],
      }}
    />,
  );

  expect(rendered.getByText('Skills (read-only): None')).toBeDefined();
  expect(rendered.getByText('Input files: None')).toBeDefined();
});
