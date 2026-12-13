import type { WriteTransaction } from '@heynixie/log/records';
import type { RuleContext, RuleSource } from '@heynixie/policy/rules';
import type { SearchableTool } from '../search/types';
import type { ToolImage } from '../types';

export interface ToolRun {
  readonly runID: string;

  readonly thread: string;

  readonly tools: readonly string[];

  // The short IDs of the connections each connector tool of the list may use, for the life of the
  // run. A tool the map leaves out reaches every live connection.
  readonly connectionPins?: Readonly<Record<string, readonly string[]>>;

  readonly model: ToolRunModel;

  // set by nixie from the task's definition, never from a tool's input: the run may write the
  // assistant's self-notes
  readonly hasSelfNoteGrant?: boolean;

  // the self-note tools that only the grant gives this run, because its definition's list leaves
  // them out: they write self-notes and nothing else
  readonly selfNoteOnlyTools?: readonly string[];

  // The skills this run may use, set by nixie from the task's definition or its start, never from
  // a tool's input. Unset for the conversation, whose list is the definitions'.
  readonly skills?: readonly string[];

  readonly stepRunID?: string;

  // the open task run, with the caps of its limits; a started task passes none
  readonly taskRun?: {
    readonly runID: string;
    readonly calls: Readonly<Record<string, number>>;
  };

  // the conversation session the step's turn runs on; absent for a call under the run's own token
  readonly session?: ToolSession;

  // The key of each step of the turn so far, the running one included. An equal call that any of
  // them queued gets that action back in place of a new one.
  readonly turnStepKeys?: readonly string[];

  // Throws when the step that made the call may store nothing more, as after a forget's finish. A
  // write the call makes outside its own call records, such as a queued action or a proposal, runs
  // it after its lease check. Absent for a step that no forget cuts.
  readonly requireUncut?: (tx: WriteTransaction) => Promise<void>;

  // the deferred tools of the loop transcript that the call's step runs on, which the search tool
  // matches; absent outside a loop step with tool search on
  readonly searchableTools?: readonly SearchableTool[];
}

// A conversation session as a tool call sees it: its random key, which a store that lasts a session
// keys its rows by, and the newest session invalidation the step saw, so a write can refuse once a
// forget ended the session.
export interface ToolSession {
  readonly key: string;
  readonly invalidatedThrough: number;

  // The SDK repeats every image a session took in each later request, so an image a tool returns
  // counts against the session's image budget, and false refuses it.
  readonly reserveImages?: (images: readonly ToolImage[]) => boolean;

  // what the session's image caps still take, counted in base64 bytes and in images, so a tool
  // that draws can refuse before it pays for a picture the model could not see
  readonly readImageRoom?: () => ImageRoom;

  // The most padded base64 bytes one drawn preview can take in a loop request.
  readonly drawPreviewBytes?: number;

  // Takes room for one image at the largest size under the key of a call, so calls that run side
  // by side cannot all pass on the same room. False means the caps have none. A key that holds
  // already stays held.
  readonly holdImageRoom?: (key: string) => boolean;

  // Frees what the key holds, once: a second release of the same key frees nothing. The call
  // frees its hold before it reserves the picture it got.
  readonly releaseImageRoom?: (key: string) => void;

  // A turn that holds a message from the owner refuses to end with nothing sent, so the model
  // replies to it.
  readonly endSilently?: () => SilentEnd;

  // what the step's calls pass to the decision point beyond the tool and its input
  readonly policy?: StepPolicyFrame;
}

export interface ImageRoom {
  readonly bytes: number;
  readonly count: number;
}

export interface StepPolicyFrame {
  readonly context: RuleContext;
  readonly definitionID: string | null;

  // the version of the job's definition that the step's task run started on; null for no job
  readonly definitionHash?: string | null;

  // the owner message that started the turn; null in a task run
  readonly turnMessageSequence: number | null;

  readonly sources: readonly RuleSource[];
}

export type SilentEnd = 'ended' | 'refused';

export interface ToolRunModel {
  readonly model: string;
  readonly profile: string;
}
