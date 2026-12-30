export { SYSTEM_FLAG } from './constants.ts';
export { parseVersionsClear } from './projection/parse-versions-clear.ts';
export { isOwnMaker } from './reach/is-own-maker.ts';
export { pickMarkStep, type MarkedItem, type MarkStep } from './reach/pick-mark-step.ts';
export { heldItemFields, isSystemInput, whoseInput } from './reach/constants.ts';
export { isWhose, readHeldItems, type HeldQuery } from './reach/read-held-items.ts';
export { readMarkStep, writeMarks, type MarkRequest } from './reach/read-mark-step.ts';
export { requireReach } from './reach/require-reach.ts';
export type { AgentLookup, HeldItem, ItemOwner, Makers, Reach, Whose } from './reach/types.ts';
export { versioned, type VersionedFactory } from './versioned.ts';

export type {
  Change,
  ChangeKind,
  ChangeOptions,
  CheckRefusal,
  EditRequest,
  FlagRequest,
  ItemHead,
  ItemRead,
  ListFilter,
  Versioned,
  VersionedCore,
  VersionedSpec,
  VersionedUndo,
  VersionHead,
  VersionsResult,
  VersionsScope,
  VersionsTables,
  WriteOptions,
} from './types.ts';
