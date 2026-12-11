type Env = Readonly<Record<string, string | undefined>>;

type LiveLoopCredential = 'anthropic-key' | 'claude-plan' | 'openai-key' | 'chatgpt-plan';

// The live row that a credential turns on: a secret that impd holds, or the model gateway's plan
// route.
type LiveLoopRow = 'held-secret' | 'plan-route';

export interface LiveLoopMode {
  readonly credential: LiveLoopCredential;
  readonly row: LiveLoopRow;
  readonly api: 'anthropic-messages' | 'openai-responses';
  readonly baseURL: string;
  readonly isPlanLogin: boolean;
}

const modes: Readonly<Record<LiveLoopCredential, Omit<LiveLoopMode, 'credential'>>> = {
  'anthropic-key': {
    row: 'held-secret',
    api: 'anthropic-messages',
    baseURL: 'https://api.anthropic.com',
    isPlanLogin: false,
  },
  'claude-plan': {
    row: 'held-secret',
    api: 'anthropic-messages',
    baseURL: 'https://api.anthropic.com',
    isPlanLogin: true,
  },
  'openai-key': {
    row: 'held-secret',
    api: 'openai-responses',
    baseURL: 'https://api.openai.com/v1',
    isPlanLogin: false,
  },
  'chatgpt-plan': {
    row: 'plan-route',
    api: 'openai-responses',
    baseURL: 'https://chatgpt.com',
    isPlanLogin: true,
  },
};

const sharedVariables = [
  'NIXIE_IMP_TEST_URL',
  'NIXIE_IMP_TEST_TOKEN',
  'NIXIE_IMP_TEST_LOOP_MANIFEST',
  'NIXIE_IMP_LIVE_LOOP_MODEL',
];

const rowVariables: Readonly<Record<LiveLoopRow, readonly string[]>> = {
  'held-secret': ['NIXIE_IMP_LIVE_LOOP_SECRET'],
  'plan-route': [
    'NIXIE_IMP_TEST_CODEX_PLAN_GATEWAY',
    'NIXIE_IMP_TEST_CODEX_PLAN_CONTROL',
    'NIXIE_IMP_TEST_CODEX_PLAN_CONTROL_TOKEN',
    'NIXIE_IMP_TEST_CODEX_PLAN_ROUTE_KEY',
  ],
};

// Each variable a live row reads a credential or its target from, which no build needs, so the
// lane's builds run without them.
export const liveLoopVariables: readonly string[] = [
  'NIXIE_IMP_LIVE_LOOP',
  'NIXIE_IMP_LIVE_LOOP_MODEL',
  ...rowVariables['held-secret'],
  ...rowVariables['plan-route'],
];

const usage = `set NIXIE_IMP_LIVE_LOOP to one of ${Object.keys(modes).join(', ')}`;

// The live rows of the imp suite spend from a real account, so NIXIE_IMP_LIVE_LOOP names the one
// credential they use, which turns on only its row. Unset with no other live variable, it is null.
export function parseLiveLoopMode(env: Env): LiveLoopMode | null {
  const value = env['NIXIE_IMP_LIVE_LOOP'] ?? '';

  if (value === '') {
    const stray = Object.keys(env).find(
      (name) =>
        (name.startsWith('NIXIE_IMP_LIVE_LOOP_') || rowVariables['plan-route'].includes(name)) &&
        (env[name] ?? '') !== '',
    );

    if (stray !== undefined) {
      throw new Error(`${stray} is set but NIXIE_IMP_LIVE_LOOP is not: ${usage}`);
    }

    return null;
  }

  const credential = Object.keys(modes).find((name): name is LiveLoopCredential => name === value);

  if (credential === undefined) {
    throw new Error(`NIXIE_IMP_LIVE_LOOP names no credential: ${usage}`);
  }

  const mode = { credential, ...modes[credential] };

  const missing = [...sharedVariables, ...rowVariables[mode.row]].filter(
    (name) => (env[name] ?? '') === '',
  );

  if (missing.length > 0) {
    throw new Error(`NIXIE_IMP_LIVE_LOOP is ${credential}, which needs ${missing.join(', ')}`);
  }

  return mode;
}
