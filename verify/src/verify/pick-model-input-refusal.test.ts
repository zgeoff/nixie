import { expect, test } from 'bun:test';
import { pickModelInputRefusal } from './pick-model-input-refusal';

test('#pickModelInputRefusal accepts an input that holds the text', () => {
  expect(pickModelInputRefusal('{"exitCode":0}', { contains: 'exitCode' })).toBeNull();
});

test('#pickModelInputRefusal refuses an input that lacks the text, and shows the input', () => {
  expect(pickModelInputRefusal('null', { contains: 'exitCode' })).toBe(
    'the model\'s last message lacks "exitCode"; it is null',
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

test('#pickModelInputRefusal refuses an input that lacks the text without showing it when --lacks is given', () => {
  expect(
    pickModelInputRefusal('[L2] https://library.test/reset?token=abc', {
      contains: '[L1]',
      lacks: 'token=',
    }),
  ).toBe('the model\'s last message lacks "[L1]"; it is 41 characters long');
});

test('#pickModelInputRefusal names where the text in --lacks sits, without that text or the input', () => {
  expect(
    pickModelInputRefusal('[L1] https://library.test/reset?token=abc', {
      contains: '[L1]',
      lacks: 'token=',
    }),
  ).toBe("the model's last message holds the text in --lacks at character 32 of 41");
});

test('#pickModelInputRefusal names the system prompt when it checks the system prompt', () => {
  expect(
    pickModelInputRefusal('You are nixie. token=abc', {
      contains: 'nixie',
      lacks: 'token=',
      inSystem: true,
    }),
  ).toBe("the model's last system prompt holds the text in --lacks at character 15 of 24");
});
