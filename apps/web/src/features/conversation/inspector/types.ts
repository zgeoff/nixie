import type { InboxID } from '../../../system/types.ts';
import type { ModuleShownItems } from '../turns/collect-shown-items.ts';
import type { PlacedTool, Turn } from '../turns/types.ts';

export interface ReplyDetails {
  readonly messageID: string;
  readonly name: string;
  readonly turn: Turn;
  readonly tools: readonly PlacedTool[];
  readonly inboxID: InboxID;
  readonly shown: readonly ModuleShownItems[];
}

export type {
  InspectableTurn,
  InspectedInput,
  InspectionSelection,
  ReadInspectedInput,
} from '../../../system/timeline/inspection/types.ts';
