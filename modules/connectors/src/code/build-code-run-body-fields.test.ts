import { expect, test } from 'bun:test';
import { buildCodeRunBodyFields } from './build-code-run-body-fields';
import { codeRunGrants } from './code-run-grants';

test('it gives a card with no fields for the input of another tool', () => {
  expect(
    buildCodeRunBodyFields({ tool: 'notes.post', thread: null, input: {}, callSequence: 1 }),
  ).toStrictEqual({ status: 'none' });
});

test('it hides the inputs and gives no block for a code.run input that does not parse', () => {
  expect(
    buildCodeRunBodyFields({
      tool: 'code.run',
      thread: null,
      input: { language: 'cobol', program: 'secret = "hunter2"' },
      callSequence: 1,
    }),
  ).toStrictEqual({ status: 'fields', fields: {}, hiddenFields: ['program', 'files', 'skills'] });
});

test.each([
  [{ path: 'orders.csv', file: 'f1' }, 'file'],
  [{ path: 'orders.csv', note: 'k3p9m2x7qa' }, 'note'],
  [{ path: 'logo.png', image: 'm4x8q2k7pa' }, 'image'],
  [{ path: 'page.txt', page: 'p7' }, 'page'],
] as const)('it shows the input file %j with the source %s and no ID', (file, source) => {
  expect(
    buildCodeRunBodyFields({
      tool: 'code.run',
      thread: null,
      input: { language: 'python', program: 'print(1)', files: [file] },
      callSequence: 1,
    }),
  ).toStrictEqual({
    status: 'fields',
    fields: {},
    hiddenFields: ['program', 'files', 'skills'],
    code: {
      runsIn: codeRunGrants.runsIn,
      network: codeRunGrants.network,
      credentials: codeRunGrants.credentials,
      skillsAccess: codeRunGrants.skills,
      skills: [],
      files: [{ path: file.path, source }],
    },
  });
});

test('it shows the skills by name and a path under out/ that the runtime parser refuses', () => {
  expect(
    buildCodeRunBodyFields({
      tool: 'code.run',
      thread: null,
      input: {
        language: 'python',
        program: 'print(1)',
        files: [{ path: 'out/report.csv', file: 'f1' }],
        skills: ['charts', 'tables'],
      },
      callSequence: 1,
    }),
  ).toMatchObject({
    code: { skills: ['charts', 'tables'], files: [{ path: 'out/report.csv', source: 'file' }] },
  });
});
