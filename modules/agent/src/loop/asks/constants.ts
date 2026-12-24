export const ASK_KINDS = { started: 'agent.ask-started', ended: 'agent.ask-ended' } as const;
export const AGENT_ASK_TYPE = 'agent.ask';

// What the rules know an ask's request by.
export const ASK_WORK = 'models.ask';
export const DEFAULT_ASKS_AT_ONCE = 4;

// How long an ask may take, from when its place comes.
export const ASK_LIMIT_MS = 60_000;

// How long a request that was cut off may still tell what it used, which is longer than a provider's
// adapter waits for it.
export const CUT_USAGE_WAIT_MS = 6000;
