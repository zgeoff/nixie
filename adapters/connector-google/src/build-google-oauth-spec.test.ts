import { expect, test } from 'bun:test';
import { buildGoogleOAuthSpec } from './build-google-oauth-spec';

test('it asks for the full drive scope and never the per-file one', () => {
  const spec = buildGoogleOAuthSpec({
    authorizeURL: 'https://accounts.example.test/authorize',
    tokenURL: 'https://accounts.example.test/token',
    revokeURL: 'https://accounts.example.test/revoke',
    issuer: 'https://accounts.example.test',
    gmailOrigin: 'https://mail.example.test',
    apisOrigin: 'https://apis.example.test',
  });

  expect(spec.scopes).toStrictEqual([
    'gmail.modify',
    'calendar.events',
    'calendar.calendarlist.readonly',
    'drive',
  ]);
});
