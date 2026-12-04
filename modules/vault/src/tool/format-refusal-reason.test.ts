import { expect, test } from 'bun:test';
import { formatRefusalReason } from './format-refusal-reason';

test('it joins the code and the sentence when a refusal has no report', () => {
  expect(formatRefusalReason({ code: 'NO_FIELD', message: 'nothing was filled' })).toBe(
    'NO_FIELD: nothing was filled',
  );
});

test('it ends with the report as JSON when a refusal has one', () => {
  const reason = formatRefusalReason({
    code: 'CROSS_ORIGIN_SUBMIT',
    message: 'the form posts elsewhere',
    report: { fields: [{ role: 'password', skipped: null }] },
  });

  expect(reason).toBe(
    'CROSS_ORIGIN_SUBMIT: the form posts elsewhere. Report: {"fields":[{"role":"password","skipped":null}]}',
  );
});

test('it leaves a null report out', () => {
  expect(formatRefusalReason({ code: 'FAILED', message: 'the browser failed', report: null })).toBe(
    'FAILED: the browser failed',
  );
});
