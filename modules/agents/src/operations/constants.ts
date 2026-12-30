import type { Impact } from '@heynixie/kernel';

export const READ_IMPACT: Impact = {
  changesData: false,
  undoable: false,
  destinations: [],
  widensAccess: false,
};

// A new actor that can run is more access, whatever it is granted, so a request from anyone but the
// user waits for them unless a rule of theirs allows it.
export const REGISTER_IMPACT: Impact = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: true,
};

// What a card says of an agent whose tools nobody chose.
export const EVERY_TOOL = 'Every tool, with each one nixie gains later';

// The words of an agent, which no rule reads.
export const AGENT_CONTENT = ['name', 'persona', 'instructions'] as const;
