import { expect, test } from 'bun:test';
import { buildSDKChangeReport } from './build-sdk-change-report.ts';

test('it runs the suite for a bump from a branch of the repository', () => {
  expect(buildSDKChangeReport({ isVersionChanged: true, isFork: false })).toStrictEqual({
    shouldRun: true,
    summary: 'The pull request changes the Agent SDK version, so the contract suite runs.\n',
    warning: null,
  });
});

test.each([{ isFork: false }, { isFork: true }])(
  'it skips the suite without a warning when the version is unchanged and isFork is $isFork',
  (row) => {
    expect(buildSDKChangeReport({ isVersionChanged: false, isFork: row.isFork })).toStrictEqual({
      shouldRun: false,
      summary:
        'The pull request leaves the Agent SDK version alone, so the contract suite is skipped.\n',
      warning: null,
    });
  },
);

test('it skips the suite with a warning that asks for a by-hand run for a bump from a fork', () => {
  expect(buildSDKChangeReport({ isVersionChanged: true, isFork: true })).toStrictEqual({
    shouldRun: false,
    summary: expect.stringMatching(/fork.*did not run.*by hand in an imp/su),
    warning: expect.stringMatching(/fork.*did not run.*by hand in an imp/su),
  });
});
