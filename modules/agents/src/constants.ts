export const AGENT_SUBJECT_TYPE = 'agents.agent';

// What all of an agent's work shares from its registration or a restore until it next retires. A
// stop is final, so each restore takes a new one, and what stopped stays stopped.
export const LIFETIME_SUBJECT_TYPE = 'agents.lifetime';

// The event that registers an agent with its actor, and the three that change it.
export const WRITTEN_KIND = 'agents.agent-written';
export const EDITED_KIND = 'agents.agent-edited';
export const RETIRED_KIND = 'agents.agent-retired';
export const RESTORED_KIND = 'agents.agent-restored';
export const MAX_NAME_CHARACTERS = 64;
export const MAX_TEXT_CHARACTERS = 32_000;
export const MAX_MODEL_CHARACTERS = 200;
export const MAX_TOOLS = 500;

// The label of an actor whose name can no longer be read.
export const UNREADABLE_LABEL = 'an agent';
