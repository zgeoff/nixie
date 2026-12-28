import { expect, test } from 'bun:test';
import { buildComputerReplies } from './build-computer-replies.ts';
import { buildScriptedBody } from './test-utils/build-scripted-body.ts';
import { getReplyContent } from './test-utils/get-reply-content.ts';

test.each(['browser_read', 'browser_click'])('it refuses %s after a failed second open', (use) => {
  const [reply] = buildComputerReplies([{ use }]);

  const body = buildScriptedBody([
    { name: 'computer_browser_open', input: {}, result: '{"tabID":"t1","viewID":"v1"}' },
    { name: 'computer_browser_open', input: {}, result: 'Refused' },
  ]);

  expect(() => getReplyContent(reply, body)).toThrow(/the computer/u);
});

test.each(['browser_read', 'browser_click'])(
  'it refuses %s when a second open fails after a click',
  (use) => {
    const [reply] = buildComputerReplies([{ use }]);

    const body = buildScriptedBody([
      { name: 'computer_browser_open', input: {}, result: '{"tabID":"t1","viewID":"v1"}' },
      {
        name: 'computer_browser_click',
        input: { viewID: 'v1', control: 'E1' },
        result: '{"tabID":"t1","viewID":"v2"}',
      },
      { name: 'computer_browser_open', input: {}, result: 'Refused' },
    ]);

    expect(() => getReplyContent(reply, body)).toThrow(/the computer/u);
  },
);

test('it names the view, the tab and the control that the computer last showed', () => {
  const replies = buildComputerReplies([
    { use: 'browser_open', input: { url: 'http://tide-shop.example/' } },
    { use: 'browser_fill', control: 'Name', input: { value: 'Marlow' } },
    { use: 'browser_read' },
  ]);

  const body = buildScriptedBody([
    {
      name: 'computer_browser_open',
      input: { url: 'http://reef.example/' },
      result: '{"tabID":"t1","viewID":"v1"}\n[E4 textbox "Name"]',
    },
    {
      name: 'computer_browser_open',
      input: { url: 'http://tide-shop.example/' },
      result: '{"tabID":"t2","viewID":"v2"}\n[E2 link "Name \\"x\\""] [E7 textbox "Name" = "Kim"]',
    },
  ]);

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    { name: 'computer_browser_open', input: { url: 'http://tide-shop.example/' } },
    {
      name: 'computer_browser_fill',
      input: { value: 'Marlow', viewID: 'v2', control: 'E7' },
    },
    { name: 'computer_browser_read', input: { tabID: 't2' } },
  ]);
});

test('it names the control that a fill of the vault presses', () => {
  const [reply] = buildComputerReplies([
    { use: 'vault_sign_in', control: 'Sign in', input: { entryID: 'acc_1' } },
  ]);

  const body = buildScriptedBody([
    {
      name: 'computer_browser_open',
      input: {},
      result: '{"tabID":"t1","viewID":"v1"}\n[E3 button "Sign in"]',
    },
  ]);

  expect(reply && getReplyContent(reply, body)).toStrictEqual({
    name: 'vault_sign_in',
    input: { entryID: 'acc_1', viewID: 'v1', submit: 'E3' },
  });
});

test('it names the control that a payment presses', () => {
  const [reply] = buildComputerReplies([
    { use: 'wallet_pay', control: 'Pay now', input: { item: 'a tide table' } },
  ]);

  const body = buildScriptedBody([
    {
      name: 'computer_browser_open',
      input: {},
      result: '{"tabID":"t1","viewID":"v1"}\n[E7 button "Pay now"]',
    },
  ]);

  expect(reply && getReplyContent(reply, body)).toStrictEqual({
    name: 'wallet_pay',
    input: { item: 'a tide table', viewID: 'v1', submit: 'E7' },
  });
});

test('it says which control the page lacks', () => {
  const [reply] = buildComputerReplies([{ use: 'browser_click', control: 'Continue' }]);

  const body = buildScriptedBody([
    {
      name: 'computer_browser_open',
      input: {},
      result: '{"tabID":"t1","viewID":"v1"}\n[E4 textbox "Name"]',
    },
  ]);

  expect(() => reply !== undefined && getReplyContent(reply, body)).toThrow(/named Continue/u);
});
