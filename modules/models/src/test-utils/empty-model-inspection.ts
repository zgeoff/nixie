import type { ModelInspection } from '../copies/types.ts';

export const EMPTY_MODEL_INSPECTION: ModelInspection = {
  requests: {
    readReport: () => Promise.resolve(null),
    readAgentName: () => Promise.resolve(null),
    readReply: () => Promise.resolve(null),
    readTurn: () => Promise.resolve([]),
    reconstruct: () => Promise.resolve({ kind: 'unavailable' }),
  },
  messageSubjectType: 'garden.message',
  version: '2.0.0',
  resolveReply: () => Promise.resolve(null),
  readTurnAgent: () => Promise.resolve(null),
  mayReadRequest: () => Promise.resolve(false),
  mayInspectSources: () => Promise.resolve(false),
};
