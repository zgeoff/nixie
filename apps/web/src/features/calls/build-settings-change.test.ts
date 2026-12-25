import { expect, test } from 'bun:test';
import { buildSettingsChange, toSettingsDraft } from './build-settings-change.ts';
import { buildMockCallsRead } from './test-utils/build-mock-calls-read.ts';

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
      ringsPerHour: '5',
    }),
  ).toStrictEqual({ dollarsPerMinute: null, ringSeconds: 30, ringsPerHour: 5 });
});

test('#toSettingsDraft shows no price as an empty field', () => {
  const settings = buildMockCallsRead({ settings: { dollarsPerMinute: null } }).settings;

  expect(toSettingsDraft(settings).dollarsPerMinute).toBe('');
});
