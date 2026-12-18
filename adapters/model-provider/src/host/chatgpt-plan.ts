import type { SendOut } from '@heynixie/agent';
import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import { CREDENTIAL_STAND_IN } from '../constants.ts';

// The addresses and the client ID of the Codex CLI at version 0.166.0. They are constants, so no
// setting can point a token elsewhere.
const ISSUER = 'https://auth.openai.com';
const CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
const CODE_URL = `${ISSUER}/api/accounts/deviceauth/usercode`;
const APPROVAL_URL = `${ISSUER}/api/accounts/deviceauth/token`;
const TOKEN_URL = `${ISSUER}/oauth/token`;
const REDIRECT_URI = `${ISSUER}/deviceauth/callback`;
const ENTER_AT = `${ISSUER}/codex/device`;
const CODE_LASTS_MS = 15 * 60 * 1000;

const OFF =
  "Device code login is off for this account. Turn it on in ChatGPT's security settings, then press Sign in again.";

const NO_ACCOUNT = 'The sign-in gave no account, plan and email, so nothing was stored.';
const REFUSED = 'OpenAI refused the sign-in. Press Sign in to try again.';

const codeAnswer = z.object({
  device_auth_id: z.string().min(1),
  user_code: z.string().min(1).optional(),
  usercode: z.string().min(1).optional(),
  interval: z.union([z.string(), z.number()]).optional(),
});

const approval = z.object({
  authorization_code: z.string().min(1),
  code_verifier: z.string().min(1),
});

const tokens = z.object({ id_token: z.string().min(1), refresh_token: z.string().min(1) });
const handleShape = z.object({ deviceAuthID: z.string(), userCode: z.string() });

// A ChatGPT plan, as v1 signed in to it: OpenAI gives a code, the user enters it there, and nixie asks
// until it is accepted, then trades the approval for a refresh token. No error here repeats an answer.
export function chatGPTPlan(send: SendOut) {
  return {
    sites: {
      origins: ['https://chatgpt.com'],
      methods: ['POST'],
      placement: {
        kind: 'stand-in',
        header: 'authorization',
        standIn: CREDENTIAL_STAND_IN,
        scheme: 'bearer',
      },
    },
    signIn: { tokenURL: TOKEN_URL, origins: [ISSUER], clientID: CLIENT_ID, format: 'json' },
    start: async (signal: AbortSignal) => {
      const response = await sendJSON(send, CODE_URL, { client_id: CLIENT_ID }, signal);

      if (response.status === 404) {
        return { kind: 'off', reason: OFF } as const;
      }

      const answer = await readAnswer(response, codeAnswer);

      const userCode = answer.user_code ?? answer.usercode;

      if (userCode === undefined) {
        throw new Error('OpenAI gave no code to enter');
      }

      return {
        kind: 'started',
        address: ENTER_AT,
        code: userCode,
        handle: JSON.stringify({ deviceAuthID: answer.device_auth_id, userCode }),
        everyMs: toEveryMs(answer.interval),
        lastsMs: CODE_LASTS_MS,
      } as const;
    },
    check: async (handle: string, signal: AbortSignal) => {
      const held = handleShape.parse(JSON.parse(handle));

      const asked = await sendJSON(
        send,
        APPROVAL_URL,
        { device_auth_id: held.deviceAuthID, user_code: held.userCode },
        signal,
      );

      // Either one means that the user has not entered the code yet.
      if (asked.status === 403 || asked.status === 404) {
        return { kind: 'waiting' } as const;
      }

      if (isRefusal(asked.status)) {
        return { kind: 'refused', reason: REFUSED } as const;
      }

      const approved = await readAnswer(asked, approval);

      const traded = await send(TOKEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: CLIENT_ID,
          code: approved.authorization_code,
          redirect_uri: REDIRECT_URI,
          code_verifier: approved.code_verifier,
        }).toString(),
        signal: toTimedSignal(signal),
      });

      if (isRefusal(traded.status)) {
        return { kind: 'refused', reason: REFUSED } as const;
      }

      const given = await readAnswer(traded, tokens);

      const account = parseAccount(given.id_token);

      return account === null
        ? ({ kind: 'refused', reason: NO_ACCOUNT } as const)
        : ({ kind: 'accepted', token: given.refresh_token, account } as const);
    },
  } as const;
}

function sendJSON(
  send: SendOut,
  url: string,
  body: Readonly<Record<string, string>>,
  signal: AbortSignal,
): Promise<Response> {
  return send(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: toTimedSignal(signal),
  });
}

const REQUEST_TIMEOUT_MS = 10_000;

function toTimedSignal(signal: AbortSignal): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
}

// Names the status alone, because an answer can hold a token.
async function readAnswer<Answer>(response: Response, shape: z.ZodType<Answer>): Promise<Answer> {
  const body: unknown = await response.json().catch(() => null);

  const parsed = shape.safeParse(body);

  if (!response.ok || !parsed.success) {
    throw new Error(
      `OpenAI answered the sign-in with status ${String(response.status)} and no more`,
    );
  }

  return parsed.data;
}

const DEFAULT_EVERY_S = 5;

function toEveryMs(interval: string | number | undefined): number {
  const seconds = Number(interval ?? DEFAULT_EVERY_S);

  return (Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_EVERY_S) * 1000;
}

// A no that asking again won't change. A busy or broken server says nothing about the sign-in.
function isRefusal(status: number): boolean {
  return status >= 400 && status < 500 && status !== 429;
}

const claims = z.object({
  email: z.string(),
  'https://api.openai.com/auth': z.object({ chatgpt_plan_type: z.string() }),
});

// Who signed in, as v1 said it, or null when the token doesn't say. Its signature isn't checked: it
// came straight from the token address over TLS.
function parseAccount(idToken: string): string | null {
  const parsed = claims.safeParse(parsePayload(idToken));

  return parsed.success
    ? `${parsed.data.email}, plan ${parsed.data['https://api.openai.com/auth'].chatgpt_plan_type}`
    : null;
}

function parsePayload(jwt: string): unknown {
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString('utf8'),
    );

    return isRecord(payload) ? payload : null;
  } catch {
    return null;
  }
}
