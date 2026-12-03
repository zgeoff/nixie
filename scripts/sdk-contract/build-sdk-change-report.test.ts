import { expect, test } from 'bun:test';
import { buildSDKChangeReport } from './build-sdk-change-report.ts';

test('it runs the suite for a bump from a branch of the repository that has the key', () => {
  expect(
    buildSDKChangeReport({ isVersionChanged: true, isFork: false, hasModelKey: true }),
  ).toStrictEqual({
    shouldRun: true,
    summary: 'The pull request changes the Agent SDK version, so the contract suite runs.\n',
    warning: null,
    exitCode: 0,
  });
});

test.each([
  { isFork: false, hasModelKey: true },
  { isFork: true, hasModelKey: false },
  { isFork: false, hasModelKey: false },
])(
  'it skips the suite and passes when the version is unchanged, with isFork $isFork and hasModelKey $hasModelKey',
  (row) => {
    expect(buildSDKChangeReport({ isVersionChanged: false, ...row })).toStrictEqual({
      shouldRun: false,
      summary:
        'The pull request leaves the Agent SDK version alone, so the contract suite is skipped.\n',
      warning: null,
      exitCode: 0,
    });
  },
);

test('it skips the suite and passes with a warning that asks for a by-hand run for a bump from a fork', () => {
  expect(
    buildSDKChangeReport({ isVersionChanged: true, isFork: true, hasModelKey: false }),
  ).toStrictEqual({
    shouldRun: false,
    summary: expect.stringMatching(/fork.*did not run.*by hand in an imp/su),
    warning: expect.stringMatching(/fork.*did not run.*by hand in an imp/su),
    exitCode: 0,
  });
});

test('it fails without running the suite for a bump when the repository has no key', () => {
  expect(
    buildSDKChangeReport({ isVersionChanged: true, isFork: false, hasModelKey: false }),
  ).toStrictEqual({
    shouldRun: false,
    summary: expect.stringMatching(/no OPENROUTER_API_KEY secret/u),
    warning: expect.stringMatching(/no OPENROUTER_API_KEY secret/u),
    exitCode: 1,
  });
});
