// The source a result names when it gives the model a skill's instructions, so the gate knows the
// model holds them.
export const SKILL_SUBJECT_TYPE = 'skill';

// The source of the skill catalog, by the hash of its text, so the model gets each catalog once.
export const CATALOG_SUBJECT_TYPE = 'skill-catalog';

// A skill that covers tools keeps its body within this, so the gate can show it whole.
export const MAX_COVERING_BODY_CHARACTERS = 24_000;
export const SKILL_EVENT_KINDS = ['skills.written', 'skills.retired'];
