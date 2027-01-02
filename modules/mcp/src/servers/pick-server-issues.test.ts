import { expect, test } from 'bun:test';
import { pickServerIssues } from './pick-server-issues.ts';

function setupTest() {
  return {
    signedIn: {
      id: 'srv-1',
      name: 'garden',
      isUnhealthy: false,
      access: {
        clientID: 'c-1',
        scopes: [],
        site: null,
        begun: null,
        tokenRef: 'token-1',
        isEnded: false,
      },
    },
  };
}

test.each([
  { title: 'answers', access: {} },
  { title: 'you never signed in to', access: { tokenRef: null } },
])('it finds no issue with a server that $title', (row) => {
  const ctx = setupTest();
  const server = { ...ctx.signedIn, access: { ...ctx.signedIn.access, ...row.access } };

  expect(pickServerIssues([server])).toStrictEqual({ isReady: true });
});

test.each([
  {
    title: 'whose sign-in ended, which only you can fix',
    access: { isEnded: true },
    isUnhealthy: false,
    text: 'The tool server garden needs a new sign-in.',
    needsUser: true,
  },
  {
    title: "that can't be reached",
    access: {},
    isUnhealthy: true,
    text: "The tool server garden can't be reached.",
    needsUser: false,
  },
])('it finds one issue for a server $title', (row) => {
  const ctx = setupTest();
  const access = { ...ctx.signedIn.access, ...row.access };
  const server = { ...ctx.signedIn, isUnhealthy: row.isUnhealthy, access };

  expect(pickServerIssues([server])).toStrictEqual({
    isReady: false,
    issues: [{ key: 'srv-1', text: row.text, needsUser: row.needsUser }],
  });
});
