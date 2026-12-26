import { buildIDToken } from './build-id-token.ts';

// A token site's answer for the account of this subject, with an ID token that stays good.
export function buildAccountAnswer(
  subject: string,
  refreshToken = `refresh-of-${subject}`,
): Response {
  const idToken = buildIDToken({
    iss: 'https://accounts.test',
    aud: 'nixie-garden',
    exp: 9_000_000_000,
    sub: subject,
    email: `${subject}@garden.test`,
  });

  return Response.json({
    access_token: `access-of-${subject}`,
    refresh_token: refreshToken,
    id_token: idToken,
  });
}
