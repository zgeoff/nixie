import { BlockList, isIPv4 } from 'node:net';
import { isOneOf, isRecord } from '@zgeoff/std';
import { EFFORTS } from '../constants.ts';
import type { ProviderAPI, ProviderCredential, ProviderProfile } from '../types.ts';
import { PRIVATE_IPV4 } from './private-ipv4.ts';

const APIS = ['anthropic-messages', 'openai-responses'] as const satisfies readonly ProviderAPI[];
const LIFETIMES = ['short', 'long'] as const;

export type ParsedProfile =
  | { readonly kind: 'valid'; readonly profile: ProviderProfile }
  | { readonly kind: 'invalid'; readonly issue: string };

// Reads a profile from plain settings, such as a distribution's environment. Each refusal names the
// setting and how to fix it, and never repeats a value, since a misplaced key could sit in one.
export function parseProviderProfile(input: unknown): ParsedProfile {
  if (!isRecord(input)) {
    return { kind: 'invalid', issue: 'pass the provider settings as an object' };
  }

  const api = input['api'];
  const model = input['model'];
  const baseURL = input['baseURL'];
  const effort = input['effort'];
  const cacheLifetime = input['cacheLifetime'] ?? 'short';

  if (typeof api !== 'string' || !isOneOf(api, APIS)) {
    return { kind: 'invalid', issue: 'set api to anthropic-messages or openai-responses' };
  }

  if (typeof model !== 'string' || model.trim() === '') {
    return { kind: 'invalid', issue: "set model to the provider's model ID" };
  }

  if (typeof effort !== 'string' || !isOneOf(effort, EFFORTS)) {
    return { kind: 'invalid', issue: 'set effort to low, medium, high, xhigh or max' };
  }

  if (typeof cacheLifetime !== 'string' || !isOneOf(cacheLifetime, LIFETIMES)) {
    return { kind: 'invalid', issue: 'set cacheLifetime to short or long' };
  }

  const urlIssue = pickBaseURLIssue(baseURL, input['within'] !== undefined);

  if (urlIssue !== null || typeof baseURL !== 'string') {
    return { kind: 'invalid', issue: urlIssue ?? 'set baseURL' };
  }

  const credential = parseCredential(api, input);
  const maxTokens = input['maxTokens'];

  if (maxTokens !== undefined && !isPositiveInteger(maxTokens)) {
    return { kind: 'invalid', issue: 'set maxTokens to a whole number above 0, or leave it out' };
  }

  if (typeof credential === 'string') {
    return { kind: 'invalid', issue: credential };
  }

  return {
    kind: 'valid',
    profile: {
      api,
      model,
      baseURL,
      credential,
      effort,
      cacheLifetime,
      ...(maxTokens === undefined ? {} : { maxTokens }),
    },
  };
}

// The guest's request carries the whole URL, so a credential in it would reach the guest.
function pickBaseURLIssue(baseURL: unknown, hasRange: boolean): string | null {
  const url = typeof baseURL === 'string' ? URL.parse(baseURL) : null;

  if (
    typeof baseURL !== 'string' ||
    url === null ||
    (url.protocol !== 'https:' && url.protocol !== 'http:')
  ) {
    return "set baseURL to the provider's https URL";
  }

  // The broker sends the real key to the base URL, so plain http stays on this machine or network. A
  // name can resolve anywhere, so only the range beside it keeps it there.
  if (url.protocol === 'http:' && !isLocalHost(url.hostname) && !hasRange) {
    return 'baseURL uses http to a host that may be public: use https, or a loopback or private address, or set within to the private range of its name';
  }

  // the same machine under another name, which no rule would match
  if (url.hostname.endsWith('.')) {
    return 'baseURL names a host with a dot at its end: leave the dot out';
  }

  if (url.username !== '' || url.password !== '') {
    return 'baseURL holds a user name or password: put the credential in its file instead';
  }

  if (url.search !== '' || url.hash !== '' || baseURL.includes('?') || baseURL.includes('#')) {
    return 'baseURL holds a query or fragment: give an origin and a path only';
  }

  if (baseURL.includes('*')) {
    return 'baseURL holds a *: name the one address';
  }

  return null;
}

// Only an address literal counts: a DNS name that starts like a private address can resolve
// anywhere. The URL parser already writes forms such as 0x7f000001 as 127.0.0.1.
const LOOPBACK_IPV4 = new BlockList();

LOOPBACK_IPV4.addSubnet('127.0.0.0', 8, 'ipv4');

function isLocalHost(hostname: string): boolean {
  if (hostname === 'localhost' || hostname === '[::1]') {
    return true;
  }

  return (
    isIPv4(hostname) &&
    (LOOPBACK_IPV4.check(hostname, 'ipv4') || PRIVATE_IPV4.check(hostname, 'ipv4'))
  );
}

// A Claude plan takes the Messages API, and a ChatGPT plan the Responses API through the model
// gateway's plan route, which holds the login of the account it names.
function parseCredential(
  api: ProviderAPI,
  input: Readonly<Record<string, unknown>>,
): ProviderCredential | string {
  const kind = input['credential'] ?? 'api_key';

  if (kind === 'api_key') {
    return { kind };
  }

  if (kind === 'claude_plan') {
    return api === 'anthropic-messages'
      ? { kind }
      : 'a claude_plan credential takes api anthropic-messages';
  }

  if (kind !== 'chatgpt_plan') {
    return 'set credential to api_key, claude_plan or chatgpt_plan';
  }

  if (api !== 'openai-responses') {
    return 'a chatgpt_plan credential takes api openai-responses';
  }

  const accountID = input['accountID'];
  const planType = input['planType'];

  if (
    typeof accountID !== 'string' ||
    accountID === '' ||
    typeof planType !== 'string' ||
    planType === ''
  ) {
    return "a chatgpt_plan credential needs accountID and planType, from the model gateway's login";
  }

  return { kind, accountID, planType };
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}
