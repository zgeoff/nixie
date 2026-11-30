import { expect, onTestFinished, test } from 'bun:test';
import { wakeMailSources } from '@heynixie/triggers/wake';
import { fillMailLists } from './fill-mail-lists';

function setupTest() {
  onTestFinished(() => {
    wakeMailSources.set([]);
  });
}

test('it accepts the assistant mailbox as an own mailbox when mail is on', () => {
  setupTest();
  fillMailLists({ mail: {} });

  expect(wakeMailSources.list()).toStrictEqual([{ source: 'mail', key: 'mail' }]);
});

test('it accepts no own mailbox when mail is off', () => {
  setupTest();
  fillMailLists({ mail: {} });
  fillMailLists({});

  expect(wakeMailSources.list()).toStrictEqual([]);
});
