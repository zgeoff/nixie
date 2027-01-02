import type { FeatureNetwork } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { z } from 'zod';
import { readCappedText } from '../guest/read-capped-text.ts';
import type { CheckedSignIn, CodeSignIn, ProviderSites } from './types.ts';

// The addresses and the client ID of the Codex CLI at version 0.166.0. They are constants, so no
// setting can point a token elsewhere.
const ISSUER = 'https://auth.openai.com';
const CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
const CODE_URL = `${ISSUER}/api/accounts/deviceauth/usercode`;
const APPROVAL_URL = `${ISSUER}/api/accounts/deviceauth/token`;
const TOKEN_URL = `${ISSUER}/oauth/token`;
const ENTER_AT = `${ISSUER}/codex/device`;
const CODE_LASTS_MS = 15 * 60 * 1000;

const OFF =
  "Device code login is off for this account. Turn it on in ChatGPT's security settings, then connect again.";

const REFUSED = 'OpenAI refused the sign-in. Connect again.';

const codeAnswer = z.object({
  device_auth_id: z.string().min(1),
  user_code: z.string().min(1).optional(),
  usercode: z.string().min(1).optional(),
  interval: z.union([z.string(), z.number()]).optional(),
});

const approvalAnswer = z.object({
  authorization_code: z.string().min(1),
  code_verifier: z.string().min(1),
});

const heldCode = z.object({ deviceAuthID: z.string(), userCode: z.string() });

// Signs in to a ChatGPT plan: OpenAI gives a code, the user types it there, and nixie asks until it
// is approved, then trades the approval for a refresh token. No error repeats an answer.
export function createChatgptSignIn(sites: ProviderSites): CodeSignIn {
  return {
    kind: 'code',
    sites,
    renewal: { tokenURL: TOKEN_URL, origins: [ISSUER], clientID: CLIENT_ID, format: 'json' },
    signInOrigin: ISSUER,
    start: async (network, signal) => {
      const response = await sendJSON(
        network,
        CODE_URL,
        { client_id: CLIENT_ID },
        toTimedSignal(signal),
      );

      if (response.status === 404) {
        return { kind: 'off', reason: OFF };
      }

      const answer = await readAnswer(response, codeAnswer);

      const userCode = answer.user_code ?? answer.usercode;

      if (userCode === undefined) {
        throw new Error('OpenAI gave no code to type');
      }

      return {
        kind: 'started',
        address: ENTER_AT,
        code: userCode,
        handle: JSON.stringify({ deviceAuthID: answer.device_auth_id, userCode }),
        everyMs: toEveryMs(answer.interval),
        lastsMs: CODE_LASTS_MS,
      };
    },
    check: async (handle, network, signal) => {
      const held = heldCode.safeParse(parseJSON(handle));

      if (!held.success) {
        throw new Error('nixie can not read the handle of this sign-in');
      }

      const timed = toTimedSignal(signal);

      const asked = await sendJSON(
        network,
        APPROVAL_URL,
        { device_auth_id: held.data.deviceAuthID, user_code: held.data.userCode },
        timed,
      );

      // Either one means that the user has not typed the code yet.
      if (asked.status === 403 || asked.status === 404) {
        return { kind: 'waiting' };
      }

      if (isRefusal(asked.status)) {
        return { kind: 'refused', reason: REFUSED };
      }

      const approval = await readAnswer(asked, approvalAnswer);

      return tradeApproval(approval, network, timed);
    },
  };
}

function sendJSON(
  network: FeatureNetwork,
  url: string,
  body: Readonly<Record<string, string>>,
  signal: AbortSignal,
): Promise<Response> {
  return network.fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
}

const LOOK_LIMIT_MS = 10_000;

// A silent service gives up a look and never the sign-in.
function toTimedSignal(signal: AbortSignal): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(LOOK_LIMIT_MS)]);
}

// An answer holds a few tokens, so a longer one is not OpenAI's.
const ANSWER_MAX_BYTES = 64 * 1024;

// Names the status alone, because an answer can hold a token.
async function readAnswer<Answer>(response: Response, shape: z.ZodType<Answer>): Promise<Answer> {
  const read = await toSettledResult(readCappedText(response, ANSWER_MAX_BYTES));

  const text = read.status === 'fulfilled' ? read.value : null;
  const value = text === null ? null : parseJSON(text);
  const parsed = shape.safeParse(value);

  if (!response.ok || !parsed.success) {
    throw new Error(
      `OpenAI answered the sign-in with status ${String(response.status)} and nothing nixie can read`,
    );
  }

  return parsed.data;
}

// null for a text that is no JSON. The parser's own error would quote the text.
function parseJSON(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text);

    return value;
  } catch {
    return null;
  }
}

const DEFAULT_EVERY_S = 5;
const LONGEST_EVERY_S = 60;

// Whole seconds, from 1 to 60, whatever OpenAI asks for.
function toEveryMs(interval: string | number | undefined): number {
  const seconds = Math.ceil(Number(interval ?? DEFAULT_EVERY_S));

  return (seconds > 0 ? Math.min(seconds, LONGEST_EVERY_S) : DEFAULT_EVERY_S) * 1000;
}

// A no that asking again won't change. A busy or broken server says nothing about the sign-in.
function isRefusal(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

const REDIRECT_URI = `${ISSUER}/deviceauth/callback`;
const NO_ACCOUNT = 'The sign-in gave no account, plan and email, so nixie kept nothing.';
const tokenAnswer = z.object({ id_token: z.string().min(1), refresh_token: z.string().min(1) });

async function tradeApproval(
  approval: z.infer<typeof approvalAnswer>,
  network: FeatureNetwork,
  signal: AbortSignal,
): Promise<CheckedSignIn> {
  const traded = await network.fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: CLIENT_ID,
      code: approval.authorization_code,
      redirect_uri: REDIRECT_URI,
      code_verifier: approval.code_verifier,
    }).toString(),
    signal,
  });

  if (isRefusal(traded.status)) {
    return { kind: 'refused', reason: REFUSED };
  }

  const given = await readAnswer(traded, tokenAnswer);

  const account = parseAccount(given.id_token);

  return account === null
    ? { kind: 'refused', reason: NO_ACCOUNT }
    : { kind: 'accepted', token: given.refresh_token, ...account };
}

const claims = z.object({
  email: z.string().min(1),
  sub: z.string().min(1).optional(),
  'https://api.openai.com/auth': z.object({
    chatgpt_plan_type: z.string().min(1),
    chatgpt_account_id: z.string().min(1).optional(),
  }),
});

// Who signed in, or null when the token doesn't say. Its signature isn't checked, because it came
// straight from the token address over TLS.
function parseAccount(idToken: string) {
  const parsed = claims.safeParse(parsePayload(idToken));

  if (!parsed.success) {
    return null;
  }

  const subject = parsed.data.sub;
  const login = parsed.data['https://api.openai.com/auth'];
  const accountID = login.chatgpt_account_id;
  const account = `${parsed.data.email}, plan ${login.chatgpt_plan_type}`;

  return subject === undefined || accountID === undefined
    ? { account }
    : { account, identity: JSON.stringify([subject, accountID]) };
}

function parsePayload(jwt: string): unknown {
  return parseJSON(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString('utf8'));
}
