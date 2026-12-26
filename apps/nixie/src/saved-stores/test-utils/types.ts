import type { ScriptedReply } from '@heynixie/agent/test-utils';
import type { TestStaging } from '@heynixie/backups/test-utils';
import type { StandInService } from '@heynixie/coding/test-utils';
import type { DevicesService } from '@heynixie/devices';
import type { Feature, JsonValue, Presence } from '@heynixie/kernel';
import type { FastmailMailbox } from '@heynixie/mailhost-fastmail/test-utils';
import type { FinishSignIn } from '@heynixie/secrets';
import type { createGrokStandIn } from '@heynixie/speech-xai/test-utils';

// What one feature adds to the story that every saved store holds.
export interface StoryPart {
  readonly feature: string;

  // Names the part and its saved stores, for a feature with more than one part. Without it, the
  // feature's name does.
  readonly name?: string;

  // Runs each operation and worker of the feature that appends an event.
  readonly write: (nixie: StoryNixie) => Promise<void>;
  readonly reads: readonly StoryRead[];

  // The address that a browser opens nixie at, for a part that adds a passkey or signs in to a site.
  // The other parts serve no browser, so none of their changes takes a tap.
  readonly origin?: string;

  // Paths in the feature's own events whose keys are data, such as 'payload.byFile'. A path in the
  // input of one of its operations starts with input, such as 'input.byFile'. End a path in .** when
  // the whole value is data, such as the JSON Schema of a tool.
  readonly dataKeys?: readonly string[];
}

type StorySpeech = ReturnType<typeof createGrokStandIn>;

interface StoryUpload {
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
}

export interface StoryScreen {
  // Waits for the region to show a page, and gives the ID that the page shows under.
  readonly readShownID: (region: string) => Promise<string>;
  readonly close: () => void;
}

export interface StoryNixie {
  // Acts as the user, and throws unless the action is done.
  readonly act: (operation: string, input: JsonValue) => Promise<JsonValue>;

  // Acts as the command on the host, as the sign-in page, or as the assistant in the conversation,
  // which reach what the user can't.
  readonly actAs: (
    caller: 'host' | 'sign-in' | 'assistant',
    operation: string,
    input: JsonValue,
  ) => Promise<JsonValue>;

  // Acts as the user on a signed-in device, whose session causes the action. An action that takes a
  // passkey tap brings the presence that the tap gave.
  readonly actOn: (
    sessionID: string,
    operation: string,
    input: JsonValue,
    presence?: Presence,
  ) => Promise<JsonValue>;

  // Checks the token that a device holds, as each request it sends does, and records the use or the
  // refusal.
  readonly checkToken: (token: string) => Promise<void>;

  // Uploads a file as the user's client does, and returns its ID for a message to name.
  readonly upload: (file: StoryUpload) => Promise<string>;

  // Adds passkeys, checks taps, and takes an input or an unlock, as the web server does for a
  // signed-in browser.
  readonly devices: () => Pick<DevicesService, 'passkeys' | 'taps' | 'recordInput' | 'unlock'>;

  // Finishes a sign-in to an outside service, as the web server does when your browser comes back.
  readonly finishSignIn: FinishSignIn;

  // Opens the page that shows the assistant's computer live, and returns the ID of its connection.
  readonly openLiveView: () => Promise<string>;

  // Holds the screen of a signed-in session open, as its page does.
  readonly followScreen: (sessionID: string, screenID: string) => StoryScreen;

  // Does one round of a worker's work, such as timers.due-timers.
  readonly runWorker: (name: string) => Promise<void>;

  // Reports a round of a worker that failed for the reason. Two in a row show in nixie's status until
  // runWorker does a good one.
  readonly failWorker: (name: string, reason: string) => Promise<void>;

  // Opens the sound of a call as the page of its tab does, with a browser that plays each reply at once.
  readonly openSound: (callID: string) => void;

  // The speech service, whose sockets say what the story has them say.
  readonly speech: StorySpeech;

  // Adds a read to the part's reads, for one whose input holds an ID that the store gave.
  readonly addRead: (read: StoryRead) => void;
  readonly advance: (durationMs: number) => void;

  // Gives the model its next answers, tool uses included, in the order it asks. A worker of the
  // thread, such as threads.conversation-1, sends the requests. The story fails when a request finds
  // no answer, and when a part ends with an answer that nothing asked for.
  readonly queueAnswers: (...answers: readonly ScriptedReply[]) => void;

  // What the model read last, such as the result of its tool, for a part that needs the ID there. A
  // model has a short ID for each thing, which no other read gives.
  readonly readLastSeen: () => string;

  // Stops nixie, which cuts a model request still open, and starts it again on the same store.
  readonly restart: () => Promise<void>;

  // Takes away every sandbox that the host holds, as after its disk is lost.
  readonly loseSandboxes: () => void;

  // Waits for the writes that nixie makes on its own.
  readonly finishWrites: () => Promise<void>;

  // The coding service, whose sessions do what the part says.
  readonly coding: Pick<
    StandInService,
    'calls' | 'addSession' | 'changeSession' | 'say' | 'setFailure'
  >;

  // The mailbox at the mail service, which outlives a restart.
  readonly mailbox: FastmailMailbox;

  // Answers for the backup sets that nixie staged, and for the stored one it asked to have back, as
  // the backup job does.
  readonly backupJob: Pick<TestStaging, 'answer' | 'answerFetch'>;

  // Backs nixie up, stops it, restores that backup and starts nixie on it, which holds all its work.
  readonly restoreBackup: () => Promise<void>;
}

export interface StoryRead {
  readonly operation: string;
  readonly input: JsonValue;
}

export interface SavedRead extends StoryRead {
  readonly output: JsonValue;
}

export interface SavedReads {
  // When the story ended, where the check stops the clock.
  readonly atMs: number;

  // The address that nixie was opened at, which an answer can hold.
  readonly origin?: string | undefined;
  readonly reads: readonly SavedRead[];
}

// Kinds that the story doesn't write, each with its reason.
export type UnwrittenKinds = Readonly<Record<string, string>>;

// Swaps features of the plan, for a test of what a changed feature does to a saved store.
export type ChangeFeatures = (features: readonly Feature[]) => readonly Feature[];
