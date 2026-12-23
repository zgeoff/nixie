import { expect, test } from 'bun:test';
import { findGrantRefusal } from './find-grant-refusal.ts';

function setupTest() {
  return {
    findRefusal: (url: string) =>
      findGrantRefusal(
        {
          tokenURL: 'https://api.mail.test/session/token',
          revokeURL: 'https://api.mail.test/session/revoke',
          authorizeURL: 'https://api.mail.test/session/ask',
        },
        new URL(url),
      ),
  };
}

test.each([
  ['its token address', 'https://api.mail.test/session/token'],
  ['its token address with a query', 'https://api.mail.test/session/token?again=1'],
  ['its token address with a last slash', 'https://api.mail.test/session/token/'],
  ['its token address with an escaped letter', 'https://api.mail.test/session/%74oken'],
  ['its revoke address', 'https://api.mail.test/session/revoke'],
  ['its authorize address', 'https://api.mail.test/session/ask'],
  ['a path under /oauth2/', 'https://api.mail.test/oauth2/v4/token'],
  ['a path under /oauth2/ on another host', 'https://files.mail.test/oauth2/token'],
  ['/oauth2 with doubled slashes and capitals', 'https://api.mail.test//OAuth2//token'],
  ['/oauth2 with an escaped slash', 'https://api.mail.test/oauth2%2Ftoken'],
  ['/oauth2 behind escaped dots', 'https://api.mail.test/messages%2F..%2Foauth2/token'],
  ['/oauth2 escaped twice', 'https://api.mail.test/oauth2%252Ftoken'],
  ['/oauth2 beside a malformed escape', 'https://api.mail.test/oauth2%2Ftoken/%ff'],
  ['/oauth2 with a parameter', 'https://api.mail.test/oauth2;v=1/token'],
  ['its token address behind escaped dots', 'https://api.mail.test/session/a%2F..%2Ftoken'],
])("it refuses a sign-in's token at %s", (_name, url) => {
  const ctx = setupTest();

  expect(ctx.findRefusal(url)).toContain("which only nixie's sign-in calls");
});

test.each([
  ['another path of the same host', 'https://api.mail.test/messages'],
  ['a path below its token address', 'https://api.mail.test/session/tokens'],
  ['a path that only starts like /oauth2', 'https://api.mail.test/oauth2-guide'],
])("it lets a sign-in's token go to %s", (_name, url) => {
  const ctx = setupTest();

  expect(ctx.findRefusal(url)).toBeNull();
});
