import { expect, test } from 'bun:test';
import { formatPreviewModelFailure } from './format-preview-model-failure.ts';

test.each([
  { output: 'unexpected response (HTTP 400)\n', detail: 'unexpected response (HTTP 400)' },
  { output: 'parse error (HTTP 502)\n', detail: 'parse error (HTTP 502)' },
  { output: 'timeout\n', detail: 'timeout' },
  { output: 'code error\n', detail: 'code error' },
  { output: 'timeout\n::error::private\n', detail: 'command failed' },
  { output: 'parse error (HTTP 502%0A::warning::private)\n', detail: 'command failed' },
  { output: 'https://private.invalid/\ncode error\n', detail: 'command failed' },
  { output: '', detail: 'command failed' },
])('it reports only $detail for probe output %j', (scenario) => {
  expect(formatPreviewModelFailure(scenario.output)).toBe(
    `the preview model gateway did not confirm the provider override refusal (${scenario.detail})`,
  );
});
