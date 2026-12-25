// The subject type of one skill of one layer, which a result names when it gives the model the
// skill's instructions, so the gate knows the model holds them.
export const SKILL_SUBJECT_TYPE = 'skills.skill';
export const SKILL_SHORT_ID_PREFIX = 'skl';

// A skill that covers tools keeps its body within this, so the gate can show it whole.
export const MAX_COVERING_BODY_CHARACTERS = 24_000;

// The subject type of one press of a skill's switch.
export const SWITCH_SUBJECT_TYPE = 'skills.switch';
export const SWITCHED_KIND = 'skills.switched';
