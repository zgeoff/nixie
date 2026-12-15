import { expect, test } from 'bun:test';
import { buildBrowserBodyFields } from './build-browser-body-fields';

test.each([
  { effects: ['fetch'], destinations: ['studio.test'], sentence: 'Follow a link to studio.test.' },
  {
    effects: ['fetch'],
    destinations: ['studio.test', 'gallery.test'],
    sentence: 'Follow a link from studio.test to gallery.test.',
  },
  {
    effects: ['fetch', 'send'],
    destinations: ['studio.test'],
    sentence: 'Click a control on studio.test. This may send information to the site.',
  },
  {
    effects: ['fetch', 'send'],
    destinations: ['studio.test', 'gallery.test'],
    sentence: 'Click a control on studio.test. This may send information to gallery.test.',
  },
])('it describes a browser click as "$sentence"', (row) => {
  const body = buildBrowserBodyFields({
    tool: 'computer.browser_click',
    effects: row.effects,
    destinations: row.destinations,
    input: { tab: 't1', element: 'E2' },
    thread: null,
    callSequence: 1,
  });

  expect(body).toStrictEqual({
    status: 'fields',
    fields: { Target: 'Control E2 in tab t1' },
    hiddenFields: ['tab', 'element', 'submit', 'value'],
    sentence: row.sentence,
    approveLabel: 'Allow once',
  });
});

test.each([
  { submit: true, sentence: 'Fill in a field and submit the form on studio.test.' },
  { submit: false, sentence: 'Fill in a field on studio.test.' },
])('it describes a browser fill as "$sentence"', (row) => {
  const body = buildBrowserBodyFields({
    tool: 'computer.browser_fill',
    destinations: ['studio.test'],
    input: { tab: 't1', element: 'E1', submit: row.submit, value: 'Sculpture' },
    thread: null,
    callSequence: 1,
  });

  expect(body).toStrictEqual({
    status: 'fields',
    fields: { Text: 'Sculpture', Target: 'Control E1 in tab t1' },
    hiddenFields: ['tab', 'element', 'submit', 'value'],
    sentence: row.sentence,
    approveLabel: 'Allow once',
  });
});
