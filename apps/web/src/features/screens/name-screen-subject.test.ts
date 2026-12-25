import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import type { ReadAct } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { nameScreenSubject } from './name-screen-subject.ts';
import {
  buildMockListedScreen,
  buildMockListedWidget,
} from './test-utils/build-mock-listed-screen.ts';

test.each([
  ['a screen', 'screens.screen', 'scn_hall', 'the screen “Hall tablet”'],
  ['a widget', 'screens.widget', 'wdg_tides', 'the widget “Tides”'],
  ['an instance', 'screens.instance', 'wdi_1', 'the widget “Tides at the pier”'],
  ['nothing once it is gone', 'screens.instance', 'wdi_gone', null],
])('#nameScreenSubject names %s', async (_case, type, id, name) => {
  const stub = buildStubNixie({
    'screens.list': [buildMockListedScreen()],
    'screens.list-widgets': [buildMockListedWidget()],
  });

  const read: ReadAct = (operation, input) => runRead(stub.nixie, operation, input);

  const named = await nameScreenSubject({ type, id }, read);

  expect(named).toBe(name);
});
