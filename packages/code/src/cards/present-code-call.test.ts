import { expect, test } from 'bun:test';
import { presentCodeCall } from './present-code-call.ts';

test('it shows the language, the program and the input paths of a held code run', () => {
  const card = presentCodeCall('code.run', {
    language: 'python',
    program: 'print(sum([12, 28]))',
    files: [{ path: 'data/costs.csv', file: '0b6f1c2e-4d7a-4e3b-9c51-2a8d6f0e7b13' }],
  });

  expect(card).toStrictEqual({
    sentence: 'Run a python program in a sandbox with no network',
    fields: [
      { label: 'Program', value: 'print(sum([12, 28]))' },
      { label: 'Input files', value: 'data/costs.csv' },
    ],
    approveLabel: 'Run program',
    drawnFrom: '',
  });
});

test('it shows the file and its caption of a held send', () => {
  const card = presentCodeCall('code.send-file', {
    file: '0b6f1c2e-4d7a-4e3b-9c51-2a8d6f0e7b13',
    caption: 'The seed costs chart',
  });

  expect(card).toStrictEqual({
    sentence: 'Send a file a code run wrote into the conversation',
    fields: [
      { label: 'File', value: '0b6f1c2e-4d7a-4e3b-9c51-2a8d6f0e7b13' },
      { label: 'Caption', value: 'The seed costs chart' },
    ],
    approveLabel: 'Send file',
    drawnFrom: '',
  });
});

test.each([
  ['code.run', { language: 'cobol', program: 'x' }],
  ['code.send-file', {}],
  ['code.forget', { run: 'r' }],
])('it draws no card for %s with the input %p', (operation, input) => {
  expect(presentCodeCall(operation, input)).toBeNull();
});
