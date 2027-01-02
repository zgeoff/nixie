import { expect, test } from 'bun:test';
import { pickSignInPage } from './pick-sign-in-page.ts';

test.each([
  {
    name: 'the enrol form',
    page: 'form',
    snapshot: '- main [ref=e1]:\n  - heading "Enrol this browser" [level=1] [ref=e2]',
  },
  {
    name: 'the conversation',
    page: 'signed-in',
    snapshot: '- main [ref=e1]:\n  - textbox "Message" [ref=e9]\n  - button "Send" [ref=e10]',
  },
  {
    name: 'the conversation before it hydrates',
    page: 'signed-in',
    snapshot:
      '- main [ref=e1]:\n  - textbox "Message" [disabled] [ref=e9]\n  - button "Send" [disabled] [ref=e10]',
  },
  {
    name: 'the conversation with a draft in the composer',
    page: 'signed-in',
    snapshot: '- textbox "Message" [ref=e9]: Heron count\n- button "Send" [ref=e10]',
  },
  {
    name: 'the page that starts a thread',
    page: 'signed-in',
    snapshot: '- textbox "Message" [ref=e9]\n- button "Start thread" [disabled] [ref=e10]',
  },
  { name: 'a loading page', page: null, snapshot: '- main [ref=e1]' },
  {
    name: 'prose that names the textbox',
    page: null,
    snapshot: '- paragraph: textbox "Message"\n- paragraph: button "Send"',
  },
  {
    name: 'prose that names the enrol heading',
    page: null,
    snapshot: '- paragraph: heading "Enrol this browser" [level=1]',
  },
  {
    name: 'a textbox named Message with no Send button',
    page: null,
    snapshot: '- textbox "Message" [ref=e9]',
  },
])('#pickSignInPage reads $name as $page', (row) => {
  expect(pickSignInPage(row.snapshot)).toBe(row.page);
});
