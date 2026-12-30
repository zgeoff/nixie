export const AGENT_SUBJECT_TYPE = 'agents.agent';
export const LIFETIME_SUBJECT_TYPE = 'agents.lifetime';

// The event that registers an agent with its actor, and its later changes.
export const WRITTEN_KIND = 'agents.agent-written';
export const EDITED_KIND = 'agents.agent-edited';
export const RETIRED_KIND = 'agents.agent-retired';
export const MAX_NAME_CHARACTERS = 64;
export const MAX_TEXT_CHARACTERS = 32_000;
export const MAX_MODEL_CHARACTERS = 200;
export const MAX_TOOLS = 500;

// The label of an actor whose name can no longer be read.
export const UNREADABLE_LABEL = 'an agent';
export const DEFAULT_CHOSEN_KIND = 'agents.default-chosen';
