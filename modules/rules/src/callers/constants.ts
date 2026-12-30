// A feature's own worker, which system takes by its actor ID.
export const FEATURE_ACTOR_PREFIX = 'system/';

// Marks a saved actor that no rule can name, so writing it back is refused and nobody takes it for a
// caller.
export const UNKNOWN_ACTOR_PREFIX = 'unknown/';
