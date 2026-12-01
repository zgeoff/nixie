import { expect, test } from 'bun:test';
import { pickModelInputRefusal } from './pick-model-input-refusal';

test('#pickModelInputRefusal accepts an input that holds the text', () => {
  expect(pickModelInputRefusal('{"exitCode":0}', { contains: 'exitCode' })).toBeNull();
});

test('#pickModelInputRefusal refuses an input that lacks the text', () => {
  expect(pickModelInputRefusal('null', { contains: 'exitCode' })).toBe(
    'the model\'s last input lacks "exitCode"; it is null',
  );
});

test('#pickModelInputRefusal accepts an input that holds the text and lacks the text in --lacks', () => {
  expect(
    pickModelInputRefusal('[L1 · library.test/reset]', {
      contains: '[L1 · library.test/reset]',
      lacks: 'token=',
    }),
  ).toBeNull();
});

test('#pickModelInputRefusal refuses an input that holds the text in --lacks', () => {
  expect(
    pickModelInputRefusal('[L1] https://library.test/reset?token=abc', {
      contains: '[L1]',
      lacks: 'token=',
    }),
  ).toBe('the model\'s last input holds "token="; it is [L1] https://library.test/reset?token=abc');
});
