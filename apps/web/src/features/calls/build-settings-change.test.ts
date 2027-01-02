import { expect, test } from 'bun:test';
import { buildSettingsChange, toSettingsDraft } from './build-settings-change.ts';
import { buildMockCallsRead } from './test-utils/build-mock-calls-read.ts';

test('it switches only the account for the same speech model and leaves the old rate behind', () => {
  const settings = buildMockCallsRead({ settings: { connectionID: 'cedar' } }).settings;

  expect(
    buildSettingsChange(settings, { ...toSettingsDraft(settings), connectionID: 'willow' }),
  ).toStrictEqual({ connectionID: 'willow' });
});

test('it keeps a price explicitly typed for another account, even at the same rate', () => {
  const settings = buildMockCallsRead({ settings: { connectionID: 'cedar' } }).settings;

  expect(
    buildSettingsChange(settings, {
      ...toSettingsDraft(settings),
      connectionID: 'willow',
      isPriceEdited: true,
    }),
  ).toStrictEqual({ connectionID: 'willow', dollarsPerMinute: 0.25 });
});

test('#buildSettingsChange holds nothing for a form that you left alone', () => {
  const settings = buildMockCallsRead().settings;

  expect(buildSettingsChange(settings, toSettingsDraft(settings))).toStrictEqual({});
});

test('#buildSettingsChange leaves the price out of a new model, so nixie clears it', () => {
  const settings = buildMockCallsRead().settings;

  expect(
    buildSettingsChange(settings, { ...toSettingsDraft(settings), model: 'speaker-2' }),
  ).toStrictEqual({ model: 'speaker-2' });
});

test('#buildSettingsChange reads each number, and an empty price as none', () => {
  const settings = buildMockCallsRead().settings;

  expect(
    buildSettingsChange(settings, {
      ...toSettingsDraft(settings),
      dollarsPerMinute: '',
      ringSeconds: '30',
    }),
  ).toStrictEqual({ dollarsPerMinute: null, ringSeconds: 30 });
});

test('#toSettingsDraft shows no price as an empty field', () => {
  const settings = buildMockCallsRead({ settings: { dollarsPerMinute: null } }).settings;

  expect(toSettingsDraft(settings).dollarsPerMinute).toBe('');
});
