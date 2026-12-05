import { expect, test } from 'bun:test';
import { buildSuiteVerdict } from './build-suite-verdict.ts';

test.each([
  {
    name: 'every test passed',
    report:
      '<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="bun test" tests="27" assertions="40" failures="0" skipped="0" time="410.2">\n</testsuites>',
  },
  {
    name: 'only the 5 broker tests skipped',
    report:
      '<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="bun test" tests="27" assertions="33" failures="0" skipped="5" time="401.7">\n</testsuites>',
  },
])('it passes when the lane passed and $name', (row) => {
  expect(buildSuiteVerdict(0, row.report)).toStrictEqual({ exitCode: 0, error: null });
});

test('it fails and names the flag and the secret when the lane passed with every test skipped', () => {
  expect(
    buildSuiteVerdict(
      0,
      '<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="bun test" tests="27" assertions="0" failures="0" skipped="27" time="0.9">\n</testsuites>',
    ),
  ).toStrictEqual({
    exitCode: 1,
    error: expect.stringMatching(
      /no test run: 27 of 27 tests skipped.*NIXIE_SDK_CONTRACT.*OPENROUTER_API_KEY/u,
    ),
  });
});

test('it fails when the lane passed with no test in it', () => {
  expect(
    buildSuiteVerdict(
      0,
      '<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="bun test" tests="0" assertions="0" failures="0" skipped="0" time="0.1">\n</testsuites>',
    ),
  ).toStrictEqual({ exitCode: 1, error: expect.stringMatching(/no test run: 0 of 0/u) });
});

test('it fails when the lane passed and wrote no report', () => {
  expect(buildSuiteVerdict(0, null)).toStrictEqual({
    exitCode: 1,
    error: expect.stringMatching(/wrote no JUnit report/u),
  });
});

test.each([
  { name: 'an empty report', report: '' },
  {
    name: 'a report with no skipped count',
    report: '<testsuites name="bun test" tests="27" failures="0">\n</testsuites>',
  },
])('it fails when the lane passed and its report is $name', (row) => {
  expect(buildSuiteVerdict(0, row.report)).toStrictEqual({
    exitCode: 1,
    error: expect.stringMatching(/has no test totals/u),
  });
});

test.each([1, 2])(
  'it keeps the lane exit code %d and adds no error when the lane failed',
  (laneExitCode) => {
    expect(
      buildSuiteVerdict(
        laneExitCode,
        '<testsuites name="bun test" tests="27" assertions="30" failures="2" skipped="3" time="390.4">\n</testsuites>',
      ),
    ).toStrictEqual({ exitCode: laneExitCode, error: null });
  },
);
