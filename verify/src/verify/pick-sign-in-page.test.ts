import { expect, test } from 'bun:test';
import { pickSignInPage } from './pick-sign-in-page';

test.each([
  {
    page: 'form',
    snapshot: '- main [ref=e1]:\n  - heading "Enrol this browser" [level=1] [ref=e2]',
  },
  {
    page: 'signed-in',
    snapshot: '- main [ref=e1]:\n  - textbox "Message" [ref=e9]\n  - button "Send" [ref=e10]',
  },
  { page: null, snapshot: '- main [ref=e1]' },
])('#pickSignInPage reads $page from the snapshot', (row) => {
  expect(pickSignInPage(row.snapshot)).toBe(row.page);
});
