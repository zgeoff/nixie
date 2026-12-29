// Generated from the operations your capability reaches. Do not edit: run
// bun run contract:operations and review the diff.
declare module '@heynixie/contract' {
  interface Operations {
    // Stops the thread's running turn, and any model request it is waiting on.
    // effects: agent.interrupt
    readonly 'agent.interrupt': {
      readonly input: {
        readonly threadID: string;
      };
      readonly output:
        | {
            readonly kind: 'interrupted';
          }
        | {
            readonly kind: 'idle';
          };
      readonly refusal: never;
    };

    // Reads the newest records of a thread's transcript, oldest first.
    // effects: agent.transcript
    readonly 'agent.transcript': {
      readonly input: {
        readonly threadID: string;
        readonly limit?: number;
      };
      readonly output: readonly {
        readonly eventID: string;
        readonly atMs: number;
        readonly kind: string;
        readonly turnID: string | null;
        readonly detail: Readonly<Record<string, unknown>>;
        readonly text: string | null;
      }[];
      readonly refusal: never;
    };

    // Reads what each turn of a thread did, oldest first: its tools and their outcomes, its reply, how full its context was, and the items it was shown.
    // effects: agent.turns
    readonly 'agent.turns': {
      readonly input: {
        readonly threadID: string;

        // field: time
        readonly sinceMs: number;

        // field: time
        readonly untilMs?: number;
      };
      readonly output: readonly {
        readonly turnID: string;

        // field: time
        readonly startedAtMs: number;
        readonly endedAtMs: number | null;
        readonly outcome: 'finished' | 'interrupted' | 'failed' | 'limit' | null;
        readonly replyID: string | null;
        readonly lastRequestID?: string;
        readonly tools: readonly {
          readonly name: string;
          readonly outcome:
            | 'done'
            | 'refused'
            | 'denied'
            | 'rejected'
            | 'asked'
            | 'withdrawn'
            | 'expired'
            | 'sending'
            | 'sent'
            | 'invalid'
            | 'unreachable'
            | 'revoked'
            | 'failed'
            | 'stopped'
            | 'diverged'
            | 'over-limit'
            | 'gated'
            | 'interrupted'
            | 'unknown'
            | null;
          readonly actionID: string | null;
        }[];
        readonly context: {
          readonly tokens: number;
          readonly window: number;
        } | null;
        readonly failedSummaries: number;
        readonly compaction: {
          readonly cause: 'threshold';
          readonly tokensBefore: number | null;
          readonly tokensAfter: number | null;
        } | null;
        readonly shownItems: readonly string[];
      }[];
      readonly refusal: never;
    };

    // Chooses which agent works in a new thread when you leave the agent out.
    // effects: agents.choose-default
    readonly 'agents.choose-default': {
      readonly input: {
        // field: id of agents.agent
        readonly agentID: string;
      };
      readonly output: {
        // field: id of agents.agent
        readonly agentID: string;
      };
      readonly refusal:
        | {
            readonly kind: 'only-owner';
          }
        | {
            readonly kind: 'unknown-accounts';
            readonly unknown: readonly string[];
            readonly available: readonly string[];
          }
        | {
            readonly kind: 'unknown-skills';
            readonly unknown: readonly string[];
            readonly available: readonly string[];
          }
        | {
            readonly kind: 'invalid-places';
            readonly sentence: string;
          }
        | {
            readonly kind: 'unknown-requester';
          }
        | {
            readonly kind: 'name-taken';
          }
        | {
            readonly kind: 'unknown-tools';
            readonly tools: readonly string[];
            readonly available: readonly string[];
          }
        | {
            readonly kind: 'beyond-your-access';
            readonly tools: readonly string[];
          }
        | {
            readonly kind: 'no-shared-memory';
          }
        | {
            readonly kind: 'needs-shared-memory';
            readonly tools: readonly string[];
          }
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'retired';
          }
        | {
            readonly kind: 'unreadable';
          }
        | {
            readonly kind: 'keeps-default';
          }
        | {
            readonly kind: 'unavailable';
          }
        | {
            readonly kind: 'stale';
            readonly current: number;
          }
        | {
            readonly kind: 'unchanged';
          };
    };

    // Creates an agent with the source agent's settings and returns its new agentID. Use it to try a variant of an existing agent. To start with your own settings, use agents_create. The new identity has its own rules and actions.
    // effects: agents.clone
    readonly 'agents.clone': {
      readonly input: {
        // field: id of agents.agent
        readonly agentID: string;
        readonly name: string;
      };
      readonly output: {
        // field: id of agents.agent
        readonly agentID: string;
        readonly version: number;
      };
      readonly refusal:
        | {
            readonly kind: 'only-owner';
          }
        | {
            readonly kind: 'unknown-accounts';
            readonly unknown: readonly string[];
            readonly available: readonly string[];
          }
        | {
            readonly kind: 'unknown-skills';
            readonly unknown: readonly string[];
            readonly available: readonly string[];
          }
        | {
            readonly kind: 'invalid-places';
            readonly sentence: string;
          }
        | {
            readonly kind: 'unknown-requester';
          }
        | {
            readonly kind: 'name-taken';
          }
        | {
            readonly kind: 'unknown-tools';
            readonly tools: readonly string[];
            readonly available: readonly string[];
          }
        | {
            readonly kind: 'beyond-your-access';
            readonly tools: readonly string[];
          }
        | {
            readonly kind: 'no-shared-memory';
          }
        | {
            readonly kind: 'needs-shared-memory';
            readonly tools: readonly string[];
          }
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'retired';
          }
        | {
            readonly kind: 'unreadable';
          }
        | {
            readonly kind: 'keeps-default';
          }
        | {
            readonly kind: 'unavailable';
          }
        | {
            readonly kind: 'stale';
            readonly current: number;
          }
        | {
            readonly kind: 'unchanged';
          };
    };

    // Creates a new agent, with an identity of its own, and returns its agentID. Use it when {{ owner.name }} wants another agent to work with them or for them. For changes to an existing agent, use agents_edit. Ask only for tools you have and the new agent needs.
    // effects: agents.create
    readonly 'agents.create': {
      readonly input: {
        readonly name: string;
        readonly persona?: string;
        readonly instructions?: string;
        readonly model?: string;
        readonly memory?: boolean;
        readonly tools?: readonly string[];
        readonly accounts?: readonly string[];
        readonly skills?: readonly string[];
        readonly places?: readonly string[];
      };
      readonly output: {
        // field: id of agents.agent
        readonly agentID: string;
        readonly version: number;
      };
      readonly refusal:
        | {
            readonly kind: 'only-owner';
          }
        | {
            readonly kind: 'unknown-accounts';
            readonly unknown: readonly string[];
            readonly available: readonly string[];
          }
        | {
            readonly kind: 'unknown-skills';
            readonly unknown: readonly string[];
            readonly available: readonly string[];
          }
        | {
            readonly kind: 'invalid-places';
            readonly sentence: string;
          }
        | {
            readonly kind: 'unknown-requester';
          }
        | {
            readonly kind: 'name-taken';
          }
        | {
            readonly kind: 'unknown-tools';
            readonly tools: readonly string[];
            readonly available: readonly string[];
          }
        | {
            readonly kind: 'beyond-your-access';
            readonly tools: readonly string[];
          }
        | {
            readonly kind: 'no-shared-memory';
          }
        | {
            readonly kind: 'needs-shared-memory';
            readonly tools: readonly string[];
          }
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'retired';
          }
        | {
            readonly kind: 'unreadable';
          }
        | {
            readonly kind: 'keeps-default';
          }
        | {
            readonly kind: 'unavailable';
          }
        | {
            readonly kind: 'stale';
            readonly current: number;
          }
        | {
            readonly kind: 'unchanged';
          };
    };

    // Changes an agent's settings and returns the new settings version. Use it to adjust the settings of an existing agent. For persona or instructions, use instructions_edit. Leaving a field out keeps its setting. Turning shared memory off removes tools that require it.
    // effects: agents.edit
    readonly 'agents.edit': {
      readonly input: {
        // field: id of agents.agent
        readonly agentID: string;
        readonly name?: string;
        readonly model?: string | null;
        readonly memory?: boolean;
        readonly accounts?: readonly string[];
        readonly skills?: readonly string[];
        readonly places?: readonly string[];
        readonly tools?: readonly string[];
      };
      readonly output: {
        readonly version: number;
      };
      readonly refusal:
        | {
            readonly kind: 'only-owner';
          }
        | {
            readonly kind: 'unknown-accounts';
            readonly unknown: readonly string[];
            readonly available: readonly string[];
          }
        | {
            readonly kind: 'unknown-skills';
            readonly unknown: readonly string[];
            readonly available: readonly string[];
          }
        | {
            readonly kind: 'invalid-places';
            readonly sentence: string;
          }
        | {
            readonly kind: 'unknown-requester';
          }
        | {
            readonly kind: 'name-taken';
          }
        | {
            readonly kind: 'unknown-tools';
            readonly tools: readonly string[];
            readonly available: readonly string[];
          }
        | {
            readonly kind: 'beyond-your-access';
            readonly tools: readonly string[];
          }
        | {
            readonly kind: 'no-shared-memory';
          }
        | {
            readonly kind: 'needs-shared-memory';
            readonly tools: readonly string[];
          }
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'retired';
          }
        | {
            readonly kind: 'unreadable';
          }
        | {
            readonly kind: 'keeps-default';
          }
        | {
            readonly kind: 'unavailable';
          }
        | {
            readonly kind: 'stale';
            readonly current: number;
          }
        | {
            readonly kind: 'unchanged';
          };
    };

    // Lists the agents you can address, with their agentID and name. Use it to find the agent for a thread or a settings change. isOriginal marks the first agent.
    // effects: agents.list
    readonly 'agents.list': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly agents: readonly {
          // field: id of agents.agent
          readonly agentID: string;
          readonly name: string | null;
          readonly state: 'active' | 'retired' | 'held';
          readonly isOriginal: boolean;
          readonly model?: string | null;
          readonly memory?: boolean;
          readonly tools?: readonly string[];
          readonly accounts?: readonly string[];
          readonly skills?: readonly string[];
          readonly places?: readonly string[];
          readonly pendingApprovals?: readonly {
            readonly operation: string;
            readonly shortID: string;
          }[];
        }[];
        readonly defaultAgentID: string | null;
      };
      readonly refusal: never;
    };

    // Retires an agent and returns its agentID. Use it when an agent should stop working permanently. Its open actions stop and its name stays on what it did.
    // effects: agents.retire
    readonly 'agents.retire': {
      readonly input: {
        // field: id of agents.agent
        readonly agentID: string;
      };
      readonly output: {
        // field: id of agents.agent
        readonly agentID: string;
      };
      readonly refusal:
        | {
            readonly kind: 'only-owner';
          }
        | {
            readonly kind: 'unknown-accounts';
            readonly unknown: readonly string[];
            readonly available: readonly string[];
          }
        | {
            readonly kind: 'unknown-skills';
            readonly unknown: readonly string[];
            readonly available: readonly string[];
          }
        | {
            readonly kind: 'invalid-places';
            readonly sentence: string;
          }
        | {
            readonly kind: 'unknown-requester';
          }
        | {
            readonly kind: 'name-taken';
          }
        | {
            readonly kind: 'unknown-tools';
            readonly tools: readonly string[];
            readonly available: readonly string[];
          }
        | {
            readonly kind: 'beyond-your-access';
            readonly tools: readonly string[];
          }
        | {
            readonly kind: 'no-shared-memory';
          }
        | {
            readonly kind: 'needs-shared-memory';
            readonly tools: readonly string[];
          }
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'retired';
          }
        | {
            readonly kind: 'unreadable';
          }
        | {
            readonly kind: 'keeps-default';
          }
        | {
            readonly kind: 'unavailable';
          }
        | {
            readonly kind: 'stale';
            readonly current: number;
          }
        | {
            readonly kind: 'unchanged';
          };
    };

    // Answers a ring, and this tab then carries the call.
    // effects: calls.answer
    readonly 'calls.answer': {
      readonly input: {
        // field: id of calls.call
        readonly callID: string;
        readonly tabID: string;
      };
      readonly output: {
        // field: id of calls.call
        readonly callID: string;
        readonly threadID: string;
      };
      readonly refusal:
        | {
            readonly kind: 'not-found';
          }
        | {
            readonly kind: 'ring-over';
          };
    };

    // Changes how calls work, such as the voice, do not disturb or what a minute costs.
    // effects: calls.change
    readonly 'calls.change': {
      readonly input: {
        readonly model?: string;
        readonly voice?: string;
        readonly dollarsPerMinute?: number | null;
        readonly doNotDisturb?: boolean;
        readonly ringSeconds?: number;
        readonly reconnectLine?: string;
      };
      readonly output: {
        readonly model: string;
        readonly voice: string;
        readonly dollarsPerMinute: number | null;
        readonly doNotDisturb: boolean;
        readonly ringSeconds: number;
        readonly reconnectLine: string;
      };
      readonly refusal: {
        readonly kind: 'no-voice';
      };
    };

    // Connects Grok Voice for calls with {{ owner.name }}, replacing any earlier key. Use it when {{ owner.name }} supplies a key for the service. If the key was pasted in chat, it stays in the conversation.
    // effects: calls.connect
    readonly 'calls.connect': {
      readonly input: {
        readonly key: string;
      };
      readonly output: null;
      readonly refusal: never;
    };

    // Declines a ringing call on every browser and says who ended it. Use calls_list to find the call. To end a call once it is answered, use calls_hang_up.
    // effects: calls.decline
    readonly 'calls.decline': {
      readonly input: {
        // field: id of calls.call
        readonly callID: string;
      };
      readonly output: {
        readonly endedBy: 'you' | 'nixie' | 'missed' | 'declined' | 'dropped';
      };
      readonly refusal:
        | {
            readonly kind: 'not-found';
          }
        | {
            readonly kind: 'answered';
          };
    };

    // Disconnects Grok Voice by removing its saved key, and returns whether a key was kept. Use it to stop using the speech service. It also ends any active call. To end a call while keeping the service connected, use calls_hang_up.
    // effects: calls.disconnect
    readonly 'calls.disconnect': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: boolean;
      readonly refusal: never;
    };

    // Ends a call and says who ended it. Use calls_list to find the call. To decline a call that is still ringing, use calls_decline.
    // effects: calls.hang-up
    readonly 'calls.hang-up': {
      readonly input: {
        // field: id of calls.call
        readonly callID: string;
      };
      readonly output: {
        readonly endedBy: 'you' | 'nixie' | 'missed' | 'declined' | 'dropped';
      };
      readonly refusal:
        | {
            readonly kind: 'not-found';
          }
        | {
            readonly kind: 'locked';
          };
    };

    // Opens the sound of a call, for the tab that carries it.
    // effects: calls.listen
    readonly 'calls.listen': {
      readonly input: {
        // field: id of calls.call
        readonly callID: string;
        readonly tabID: string;
      };
      readonly output: {
        // field: id of calls.call
        readonly callID: string;
      };
      readonly refusal:
        | {
            readonly kind: 'not-found';
          }
        | {
            readonly kind: 'other-tab';
          };
    };

    // Reads the active call, call settings, available voices and the state of a specified call. Use it to check whether do not disturb is on or a call is still going. Use calls_list for earlier calls. The isHere field is false when there is no browser session.
    // effects: calls.read
    readonly 'calls.read': {
      readonly input: {
        // field: id of calls.call
        readonly callID?: string;
      };
      readonly output: {
        readonly isConnected: boolean;
        readonly service: string;
        readonly origin: string;
        readonly voices: readonly string[];
        readonly defaultModel: string;
        readonly settings: {
          readonly model: string;
          readonly voice: string;
          readonly dollarsPerMinute: number | null;
          readonly doNotDisturb: boolean;
          readonly ringSeconds: number;
          readonly reconnectLine: string;
        };
        readonly call: {
          // field: id of calls.call
          readonly callID: string;
          readonly threadID: string;
          readonly state: 'ringing' | 'connecting' | 'live';
          readonly isHere: boolean;
          readonly startedAtMs: number | null;
          readonly ringEndsAtMs: number | null;
        } | null;
        readonly asked: {
          readonly state: 'ringing' | 'connecting' | 'live' | 'ended';
          readonly endedBy: 'you' | 'nixie' | 'missed' | 'declined' | 'dropped' | null;
          readonly isHere: boolean;
          readonly wasLive: boolean;
        } | null;
      };
      readonly refusal: never;
    };

    // Starts a call with the assistant, which this tab carries.
    // effects: calls.start
    readonly 'calls.start': {
      readonly input: {
        readonly tabID: string;
      };
      readonly output: {
        // field: id of calls.call
        readonly callID: string;
        readonly threadID: string;
      };
      readonly refusal:
        | {
            readonly kind: 'not-connected';
          }
        | {
            readonly kind: 'call-running';
          };
    };

    // Forgets the run and its private output files. The action result keeps the output it shows. Files the program wrote and messages that sent them stay.
    // effects: code.forget
    readonly 'code.forget': {
      readonly input: {
        // field: id of code.run
        readonly run: string;
      };
      readonly output: {
        readonly kind: 'forgotten';
        readonly erasedEvents: number;
      };
      readonly refusal: {
        readonly kind: 'not-found';
      };
    };

    // Returns the IDs of files sent to {{ owner.name }}, in the order you name them. A sent file stays in the result even after nixie forgets the file, until its last send is forgotten.
    // effects: code.read-sent
    readonly 'code.read-sent': {
      readonly input: {
        readonly fileIDs: readonly string[];
      };
      readonly output: {
        readonly sent: readonly string[];
      };
      readonly refusal: never;
    };

    // Runs a short program, such as a calculation, a file conversion or a chart, and returns its exit code, its output and the files it wrote, each with a file ID. Use it when an answer needs exact numbers or a made file, and give the file to {{ owner.name }} with files_send. Each call starts in an empty sandbox with no network, no credentials and no way to call your other tools, so pass what it needs in files. It reads each skill you name in skills, under /skills/. It holds Python 3.15.3 with numpy, pandas, scipy, duckdb, matplotlib with Pillow, openpyxl, pdfplumber and python-docx, Bun, and bash, sqlite, jq, ripgrep, git and the common file and text tools. Nothing can be installed, and it has no ffmpeg, polars or ImageMagick. The program has 512 MiB of memory, so read a CSV over about 90 MB with duckdb and not pandas. It runs 60 s at most, and limit names a limit it reached, with the output so far. The result includes the first 32 KiB of each stream, with the rest as a file. Direct calls show up to 4 images. Scripts get their file IDs in pictures.
    // effects: code.run
    readonly 'code.run': {
      readonly input: {
        readonly language: 'python' | 'javascript' | 'typescript' | 'bash';
        readonly program: string;
        readonly files?: readonly {
          readonly path: string;

          // field: file
          readonly fileID?: string;

          // field: id of notebook.note
          readonly noteID?: string;

          // field: id of web.page
          readonly pageID?: string;
        }[];
        readonly skills?: readonly string[];
      };
      readonly output: {
        readonly kind: 'ran';

        // field: id of code.run
        readonly run: string;
        readonly exitCode: number | null;
        readonly signal: string | null;
        readonly stdout: {
          // field: outside-text
          readonly text: string;
          readonly bytes: number;
          readonly isCut: boolean;
          readonly fileID: string | null;
        };
        readonly stderr: {
          // field: outside-text
          readonly text: string;
          readonly bytes: number;
          readonly isCut: boolean;
          readonly fileID: string | null;
        };
        readonly limit: {
          readonly kind: 'wall_time' | 'memory' | 'killed' | 'output' | 'files';
          readonly sentence: string;
        } | null;
        readonly filesLeftOut: number;
        readonly seconds: number;
        readonly files: readonly {
          // field: file
          readonly fileID: string;

          // field: outside-text
          readonly path: string;
          readonly bytes: number;
          readonly mediaType: string;
        }[];
        readonly pictures: readonly string[];
      };
      readonly refusal: {
        readonly kind: 'refused';
        readonly message: string;
      };
    };

    // Shows {{ owner.name }} a file under your reply: an image inline, and any other file as a download. Use it to hand over a file, because {{ owner.name }} sees no file until you send it. Send one file per call. In a task, also name the file's ID in your report, so the conversation can open it. It sends nothing outside nixie, and it refuses a forgotten file and the output that a code run printed.
    // effects: code.send-file
    readonly 'code.send-file': {
      readonly input: {
        // field: file
        readonly fileID: string;
        readonly caption?: string;
      };
      readonly output: {
        readonly kind: 'sent';

        // field: file
        readonly fileID: string;

        // field: outside-text
        readonly name: string;
        readonly bytes: number;
        readonly mediaType: string;
      };
      readonly refusal: {
        readonly kind: 'refused';
        readonly message: string;
      };
    };

    // Takes a coding session that ended or was let go off the tasks page. Its history stays.
    // effects: coding.close
    readonly 'coding.close': {
      readonly input: {
        // field: id of coding.session
        readonly codingID: string;
      };
      readonly output: {
        // field: id of coding.session
        readonly codingID: string;
      };
      readonly refusal:
        | {
            readonly kind: 'no-service';
          }
        | {
            readonly kind: 'unknown-session';
          }
        | {
            readonly kind: 'not-followed';
          }
        | {
            readonly kind: 'still-starting';
          }
        | {
            readonly kind: 'has-ended';
          }
        | {
            readonly kind: 'already-followed';
          }
        | {
            readonly kind: 'still-followed';
          }
        | {
            readonly kind: 'already-closed';
          }
        | {
            readonly kind: 'unlisted-target';
            readonly target: string;
            readonly targets: readonly string[];
          };
    };

    // Connects a coding service so you can start and follow sessions. Reconnecting to the same address replaces the key, machines and agent and keeps the sessions. {{ owner.nameAtSentenceStart }} can approve it on a card. A key pasted in chat stays in that transcript.
    // effects: coding.connect
    readonly 'coding.connect': {
      readonly input: {
        readonly url: string;
        readonly key: string;
        readonly principal: string;
        readonly targets: readonly string[];
        readonly agent?: string;
        readonly within?: string;
      };
      readonly output: {
        readonly serviceID: string;
      };
      readonly refusal: {
        readonly kind: 'other-service';
        readonly url: string;
      };
    };

    // Disconnects the coding service, erases its key and lets go of each session. The sessions keep running in the service.
    // effects: coding.disconnect
    readonly 'coding.disconnect': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly letGo: number;
      };
      readonly refusal: {
        readonly kind: 'no-service';
      };
    };

    // Erases an ended coding session. Messages, previous results and the coding service’s own records stay.
    // effects: coding.forget
    readonly 'coding.forget': {
      readonly input: {
        // field: id of coding.session
        readonly codingID: string;
      };
      readonly output: {
        // field: id of coding.session
        readonly codingID: string;
      };
      readonly refusal:
        | {
            readonly kind: 'no-service';
          }
        | {
            readonly kind: 'unknown-session';
          }
        | {
            readonly kind: 'not-followed';
          }
        | {
            readonly kind: 'still-starting';
          }
        | {
            readonly kind: 'has-ended';
          }
        | {
            readonly kind: 'already-followed';
          }
        | {
            readonly kind: 'still-followed';
          }
        | {
            readonly kind: 'already-closed';
          }
        | {
            readonly kind: 'unlisted-target';
            readonly target: string;
            readonly targets: readonly string[];
          };
    };

    // Lists the coding sessions that nixie follows, each with its state and whether nixie started or joined it.
    // effects: coding.list
    readonly 'coding.list': {
      readonly input: {
        readonly ended?: boolean;
      };
      readonly output: {
        readonly sessions: readonly {
          // field: id of coding.session
          readonly codingID: string;

          // field: outside-text
          readonly name: string;
          readonly state:
            | 'starting'
            | 'running'
            | 'waiting'
            | 'idle'
            | 'ended'
            | 'gone'
            | 'failed'
            | 'lost';
          readonly how: 'started' | 'joined';
          readonly lastEventAtMs: number | null;
        }[];
      };
      readonly refusal: never;
    };

    // Asks a coding session a side question, without changing what it works on. Use it to learn how far it got, or why it chose something. The answer comes later, as a message that wakes you, and never in the result.
    // effects: coding.message
    readonly 'coding.message': {
      readonly input: {
        // field: id of coding.session
        readonly codingID: string;
        readonly text: string;
      };
      readonly output: {
        // field: id of coding.session
        readonly codingID: string;

        // field: outside-text
        readonly messageID: string;
      };
      readonly refusal:
        | {
            readonly kind: 'no-service';
          }
        | {
            readonly kind: 'unknown-session';
          }
        | {
            readonly kind: 'not-followed';
          }
        | {
            readonly kind: 'still-starting';
          }
        | {
            readonly kind: 'has-ended';
          }
        | {
            readonly kind: 'already-followed';
          }
        | {
            readonly kind: 'still-followed';
          }
        | {
            readonly kind: 'already-closed';
          }
        | {
            readonly kind: 'unlisted-target';
            readonly target: string;
            readonly targets: readonly string[];
          };
    };

    // Reads what nixie keeps of one coding session: its brief and its history.
    // effects: coding.open
    readonly 'coding.open': {
      readonly input: {
        // field: id of coding.session
        readonly codingID: string;
        readonly before?: number;
      };
      readonly output: {
        // field: id of coding.session
        readonly codingID: string;

        // field: outside-text
        readonly name: string;
        readonly brief: string | null;
        readonly how: 'found' | 'started' | 'joined';
        readonly state:
          | 'starting'
          | 'running'
          | 'waiting'
          | 'idle'
          | 'ended'
          | 'gone'
          | 'failed'
          | 'lost';
        readonly question: string | null;
        readonly repo: {
          readonly url: string;
          readonly ref: string;
        } | null;
        readonly target: string | null;
        readonly isFollowed: boolean;
        readonly isClosed: boolean;
        readonly isPaused: boolean;
        readonly isStopWanted: boolean;

        // field: time
        readonly sinceMs: number;
        readonly lastEventAtMs: number | null;
        readonly history: readonly {
          readonly eventID: string;
          readonly what:
            | 'running'
            | 'waiting'
            | 'idle'
            | 'ended'
            | 'gone'
            | 'progress'
            | 'blocked'
            | 'decision'
            | 'answered'
            | 'unanswered'
            | 'lost'
            | 'message-waiting'
            | 'message-sent'
            | 'message-failed'
            | 'message-unsure';

          // field: time
          readonly atMs: number;
          readonly text: string | null;
        }[];
        readonly next: number | null;
      };
      readonly refusal:
        | {
            readonly kind: 'no-service';
          }
        | {
            readonly kind: 'unknown-session';
          }
        | {
            readonly kind: 'not-followed';
          }
        | {
            readonly kind: 'still-starting';
          }
        | {
            readonly kind: 'has-ended';
          }
        | {
            readonly kind: 'already-followed';
          }
        | {
            readonly kind: 'still-followed';
          }
        | {
            readonly kind: 'already-closed';
          }
        | {
            readonly kind: 'unlisted-target';
            readonly target: string;
            readonly targets: readonly string[];
          };
    };

    // Reads a coding session: its state, what it waits for, and the last 2,000 characters of its last reply. Use it when the session wakes you, or before you steer it. A session that has not begun reads as starting, or as unknown when nixie cannot tell whether it started. Pass notes to catch up on what it noted.
    // effects: coding.read
    readonly 'coding.read': {
      readonly input: {
        // field: id of coding.session
        readonly codingID: string;
        readonly prompt?: boolean;
        readonly turns?: number;
        readonly notes?: {
          readonly before?: string;
        };
      };
      readonly output:
        | {
            readonly kind: 'session';
            readonly state: 'running' | 'waiting' | 'idle' | 'ended' | 'gone';
            readonly question: string | null;
            readonly lastReply: {
              // field: outside-text
              readonly text: string;
              readonly isCut: boolean;
            } | null;
            readonly prompt?: {
              // field: outside-text
              readonly text: string;
              readonly isCut: boolean;
            } | null;
            readonly turns?: {
              readonly turns:
                | readonly {
                    // field: outside-text
                    readonly user: string;

                    // field: outside-text
                    readonly assistant: string;
                    readonly tools: readonly string[];
                  }[]
                | null;
              readonly isCut: boolean;
            };
          }
        | {
            readonly kind: 'not-begun';
            readonly state: 'starting' | 'unknown';
          }
        | {
            readonly kind: 'notes';
            readonly notes: readonly {
              // field: time
              readonly atMs: number;
              readonly label: 'progress' | 'blocked' | 'decision';

              // field: outside-text
              readonly text: string;
              readonly part?: number;
            }[];
            readonly next: string | null;
          };
      readonly refusal:
        | {
            readonly kind: 'no-service';
          }
        | {
            readonly kind: 'unknown-session';
          }
        | {
            readonly kind: 'not-followed';
          }
        | {
            readonly kind: 'still-starting';
          }
        | {
            readonly kind: 'has-ended';
          }
        | {
            readonly kind: 'already-followed';
          }
        | {
            readonly kind: 'still-followed';
          }
        | {
            readonly kind: 'already-closed';
          }
        | {
            readonly kind: 'unlisted-target';
            readonly target: string;
            readonly targets: readonly string[];
          };
    };

    // Reads which coding service is connected, and whether it takes its key.
    // effects: coding.read-service
    readonly 'coding.read-service': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly service: {
          readonly url: string;
          readonly within: string | null;
          readonly targets: readonly string[];
          readonly agent: string | null;
          readonly principal: string;
          readonly keyRefused: string | null;
        } | null;
      };
      readonly refusal: never;
    };

    // Stops a coding session that nixie started, or lets go of one that you joined, which then keeps running in its service. state is ended or let-go, or stopping for a session that is still starting and stops once it has begun.
    // effects: coding.stop
    readonly 'coding.stop': {
      readonly input: {
        // field: id of coding.session
        readonly codingID: string;
      };
      readonly output: {
        // field: id of coding.session
        readonly codingID: string;
        readonly state: 'ended' | 'let-go' | 'stopping';
      };
      readonly refusal:
        | {
            readonly kind: 'no-service';
          }
        | {
            readonly kind: 'unknown-session';
          }
        | {
            readonly kind: 'not-followed';
          }
        | {
            readonly kind: 'still-starting';
          }
        | {
            readonly kind: 'has-ended';
          }
        | {
            readonly kind: 'already-followed';
          }
        | {
            readonly kind: 'still-followed';
          }
        | {
            readonly kind: 'already-closed';
          }
        | {
            readonly kind: 'unlisted-target';
            readonly target: string;
            readonly targets: readonly string[];
          };
    };

    // Hands the computer back to the assistant, from the page that holds it.
    // effects: computer.hand-back
    readonly 'computer.hand-back': {
      readonly input: {
        readonly connectionID: string;
      };
      readonly output: {
        readonly heldForMs: number;
      };
      readonly refusal: {
        readonly kind:
          | 'already-asked'
          | 'held'
          | 'no-computer'
          | 'not-asked'
          | 'not-held'
          | 'page-closed';
        readonly message: string;
      };
    };

    // Says who holds the computer, and whether the assistant asks for a take-over.
    // effects: computer.read
    readonly 'computer.read': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly hold: {
          readonly sinceMs: number;
        } | null;
        readonly ask: {
          // field: outside-text
          readonly reason: string;
          readonly askedAtMs: number;
          readonly lapsesAtMs: number;
        } | null;
      };
      readonly refusal: never;
    };

    // Takes over the computer from the assistant, in the page that shows it live.
    // effects: computer.take-over
    readonly 'computer.take-over': {
      readonly input: {
        readonly connectionID: string;
      };
      readonly output: {
        readonly takenOverAtMs: number;
      };
      readonly refusal: {
        readonly kind:
          | 'already-asked'
          | 'held'
          | 'no-computer'
          | 'not-asked'
          | 'not-held'
          | 'page-closed';
        readonly message: string;
      };
    };

    // Shows the screen of the computer live. It opens over a live connection.
    // effects: computer.watch
    readonly 'computer.watch': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly connectionID: string;
        readonly actionID: string;
      };
      readonly refusal: {
        readonly kind:
          | 'already-asked'
          | 'held'
          | 'no-computer'
          | 'not-asked'
          | 'not-held'
          | 'page-closed';
        readonly message: string;
      };
    };

    // Adds an agent to a thread and optionally shares earlier messages.
    // effects: conversation.add-agent
    readonly 'conversation.add-agent': {
      readonly input: {
        // field: id of agents.agent
        readonly agentID: string;

        // field: id of conversation.thread
        readonly threadID: string;
        readonly share?: readonly string[];
      };
      readonly output: {
        readonly threadID: string;
        readonly agentID: string;
        readonly membershipID: string;
        readonly membershipVersion: number;
      };
      readonly refusal:
        | {
            readonly kind: 'unknown-author';
          }
        | {
            readonly kind: 'unknown-thread';
          }
        | {
            readonly kind: 'unknown-agent';
          }
        | {
            readonly kind: 'already-participating';
          }
        | {
            readonly kind: 'unknown-share';
            readonly messageID: string;
          }
        | {
            readonly kind: 'stale-membership';
          }
        | {
            readonly kind: 'last-participant';
          }
        | {
            readonly kind: 'no-file';
            readonly fileID: string;
          }
        | {
            readonly kind: 'too-many-files';
            readonly fileID: string;
          };
    };

    // Cancels future openings and returns the schedule ID. Use this when you need the schedule to stop opening fresh threads. Threads it already opened keep going.
    // effects: conversation.cancel-schedule
    readonly 'conversation.cancel-schedule': {
      readonly input: {
        // field: id of conversation.schedule
        readonly scheduleID: string;
      };
      readonly output: {
        // field: id of conversation.schedule
        readonly scheduleID: string;
      };
      readonly refusal: {
        readonly kind:
          | 'past'
          | 'unavailable'
          | 'unknown-author'
          | 'unknown-schedule'
          | 'closed'
          | 'unreadable';
        readonly sentence: string;
      };
    };

    // Changes the model an agent uses in a thread.
    // effects: conversation.change-model
    readonly 'conversation.change-model': {
      readonly input: {
        readonly model: string | null;

        // field: id of conversation.thread
        readonly threadID: string;
        readonly agentID: string;
      };
      readonly output: {
        readonly membershipID: string;
        readonly threadID: string;
        readonly inboxID: string;
        readonly agentID: string;
        readonly model: string | null;
      };
      readonly refusal: {
        readonly kind: 'no-participant' | 'unknown-model';
      };
    };

    // Opens a thread with a message from the composer.
    // effects: conversation.create-thread
    readonly 'conversation.create-thread': {
      readonly input: {
        readonly message: string;
        readonly files?: readonly string[];
        readonly agentID?: string;
        readonly model?: string;
        readonly pasted?: readonly {
          readonly start: number;
          readonly end: number;
          readonly source: 'pasted' | 'dropped';
        }[];
        readonly zone?: string;

        // field: time
        readonly writtenAtMs?: number;
      };
      readonly output: {
        readonly threadID: string;
        readonly messageID: string;
        readonly wakes: boolean;
        readonly wakeLimitReached: boolean;
      };
      readonly refusal:
        | {
            readonly kind: 'unknown-agent';
          }
        | {
            readonly kind: 'unknown-author';
          }
        | {
            readonly kind: 'unknown-thread';
          }
        | {
            readonly kind: 'unknown-reply';
          }
        | {
            readonly kind: 'membership-changed';
            readonly membershipVersion: number;
          }
        | {
            readonly kind: 'no-file';
            readonly fileID: string;
          }
        | {
            readonly kind: 'too-many-files';
            readonly fileID: string;
          };
    };

    // Changes the message or timing of future openings and returns the updated timing. Pass message, when or both. If you change the message, you become its author. To change the agent, cancel this schedule and make another. A held schedule stays held after an edit.
    // effects: conversation.edit-schedule
    readonly 'conversation.edit-schedule': {
      readonly input: {
        // field: id of conversation.schedule
        readonly scheduleID: string;
        readonly message?: string;
        readonly when?:
          | {
              // field: time
              readonly at: number;
            }
          | {
              readonly schedule: {
                readonly repeat: {
                  readonly frequency:
                    | 'minutely'
                    | 'hourly'
                    | 'daily'
                    | 'weekly'
                    | 'monthly'
                    | 'yearly';
                  readonly interval?: number;
                  readonly byDay?: readonly (
                    | 'mon'
                    | 'tue'
                    | 'wed'
                    | 'thu'
                    | 'fri'
                    | 'sat'
                    | 'sun'
                    | {
                        readonly day: 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
                        readonly nth?: number;
                      }
                  )[];
                  readonly byMonthDay?: readonly number[];
                  readonly byMonth?: readonly number[];
                  readonly at?: readonly string[];
                  readonly starts?: string;
                };
                readonly hours?: {
                  readonly from: string;
                  readonly until: string;
                };
                readonly zone?: string;
                readonly catchUp?: 'once' | 'skip';
              };
            };
      };
      readonly output: {
        // field: id of conversation.schedule
        readonly scheduleID: string;
        readonly timing: string;
        readonly next: readonly number[];
      };
      readonly refusal: {
        readonly kind:
          | 'past'
          | 'unavailable'
          | 'unknown-author'
          | 'unknown-schedule'
          | 'closed'
          | 'unreadable';
        readonly sentence: string;
      };
    };

    // Finds threads by subject with the agents in each.
    // effects: conversation.find
    readonly 'conversation.find': {
      readonly input: {
        readonly cursor?: string;
        readonly query?: string;
      };
      readonly output: {
        readonly items: readonly {
          readonly threadID: string;
          readonly membershipVersion: number;
          readonly participants: readonly {
            readonly membershipID: string;
            readonly threadID: string;
            readonly inboxID: string;
            readonly agentID: string;
            readonly model: string | null;
          }[];
          readonly subject: string;
          readonly messageID: string | null;
        }[];
        readonly next: string | null;
      };
      readonly refusal: never;
    };

    // Forgets one message of this conversation, or the record and the result of one tool call of yours. It erases the selected record. Other records, including past model requests and transcripts, can still repeat those words. Use it when {{ owner.name }} asks you to forget something that was said or read here. It can't be undone. What you wrote to make a call stays, and so does a memory or a note that quotes the words.
    // effects: conversation.forget
    readonly 'conversation.forget': {
      readonly input: {
        readonly messageID?: string;

        // field: id of kernel.action
        readonly actionID?: string;
      };
      readonly output: {
        readonly kind: 'forgotten';
      };
      readonly refusal:
        | {
            readonly kind: 'already-forgotten';
          }
        | {
            readonly kind: 'not-found';
          };
    };

    // Lists threads by their latest change with the agents in each.
    // effects: conversation.list
    readonly 'conversation.list': {
      readonly input: {
        readonly cursor?: string;
      };
      readonly output: {
        readonly items: readonly {
          readonly threadID: string;
          readonly membershipVersion: number;
          readonly participants: readonly {
            readonly membershipID: string;
            readonly threadID: string;
            readonly inboxID: string;
            readonly agentID: string;
            readonly model: string | null;
          }[];
          readonly subject: string;
          readonly messageID: string | null;
        }[];
        readonly next: string | null;
      };
      readonly refusal: never;
    };

    // Lists scheduled threads, most recently set first. Each shows its agent, opening message, author, original setter, next time and state. A held schedule shows why it could not open a thread. Pass next as cursor when more schedules remain.
    // effects: conversation.list-schedules
    readonly 'conversation.list-schedules': {
      readonly input: {
        readonly cursor?: string;
      };
      readonly output: {
        readonly items: readonly {
          readonly agentID: string;
          readonly author:
            | {
                readonly kind: 'user';
              }
            | {
                readonly kind: 'agent';
                readonly agentID: string;
              };
          readonly setBy:
            | {
                readonly kind: 'user';
              }
            | {
                readonly kind: 'agent';
                readonly agentID: string;
              };
          readonly originThreadID: string | null;
          readonly message: string;
          readonly when:
            | {
                // field: time
                readonly at: number;
              }
            | {
                readonly schedule: {
                  readonly repeat: {
                    readonly frequency:
                      | 'minutely'
                      | 'hourly'
                      | 'daily'
                      | 'weekly'
                      | 'monthly'
                      | 'yearly';
                    readonly interval?: number;
                    readonly byDay?: readonly (
                      | 'mon'
                      | 'tue'
                      | 'wed'
                      | 'thu'
                      | 'fri'
                      | 'sat'
                      | 'sun'
                      | {
                          readonly day: 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
                          readonly nth?: number;
                        }
                    )[];
                    readonly byMonthDay?: readonly number[];
                    readonly byMonth?: readonly number[];
                    readonly at?: readonly string[];
                    readonly starts?: string;
                  };
                  readonly hours?: {
                    readonly from: string;
                    readonly until: string;
                  };
                  readonly zone: string;
                  readonly catchUp: 'once' | 'skip';
                };
              };

          // field: id of conversation.schedule
          readonly scheduleID: string;
          readonly timing: string;
          readonly nextAtMs: number | null;
          readonly state: 'scheduled' | 'held' | 'opened' | 'cancelled';
          readonly reason: string | null;
        }[];
        readonly next: string | null;
      };
      readonly refusal: never;
    };

    // Posts a message in the conversation.
    // effects: conversation.post
    readonly 'conversation.post': {
      readonly input: {
        readonly text: string;
        readonly pasted?: readonly {
          readonly start: number;
          readonly end: number;
          readonly source: 'pasted' | 'dropped';
        }[];
        readonly files?: readonly string[];
        readonly zone?: string;

        // field: time
        readonly writtenAtMs?: number;
      };
      readonly output: {
        readonly messageID: string;
      };
      readonly refusal: {
        readonly kind: 'no-file' | 'too-many-files';
        readonly fileID: string;
      };
    };

    // Reads the conversation a page at a time, oldest first. Pass newest for the last page, then the first message ID of a page as beforeMessageID for the page before it.
    // effects: conversation.read
    readonly 'conversation.read': {
      readonly input: {
        readonly afterMessageID?: string;
        readonly beforeMessageID?: string;
        readonly newest?: true;
        readonly messageID?: string;
        readonly forgotten?: true;
        readonly limit?: number;
      };
      readonly output: readonly (
        | {
            readonly messageID: string;

            // field: time
            readonly atMs: number;
            readonly author: {
              readonly kind: 'actor';
              readonly actorID: string;
            };
            readonly state: 'present';

            // field: owner-text
            readonly text: string;
            readonly files?: readonly string[];
          }
        | {
            readonly messageID: string;

            // field: time
            readonly atMs: number;
            readonly author: {
              readonly kind: 'sender';
              readonly sender: string;
              readonly threadID?: string;
              readonly isAbout?: true;
            };
            readonly state: 'present';
            readonly text: string;
            readonly files?: readonly string[];
          }
        | {
            readonly messageID: string;

            // field: time
            readonly atMs: number;
            readonly author:
              | {
                  readonly kind: 'actor';
                  readonly actorID: string;
                }
              | {
                  readonly kind: 'sender';
                  readonly sender: string;
                  readonly threadID?: string;
                  readonly isAbout?: true;
                };
            readonly state: 'fresh-start';
          }
        | {
            readonly messageID: string;

            // field: time
            readonly atMs: number;
            readonly author:
              | {
                  readonly kind: 'actor';
                  readonly actorID: string;
                }
              | {
                  readonly kind: 'sender';
                  readonly sender: string;
                  readonly threadID?: string;
                  readonly isAbout?: true;
                };
            readonly state: 'forgotten';
          }
        | {
            readonly messageID: string;

            // field: time
            readonly atMs: number;
            readonly author:
              | {
                  readonly kind: 'actor';
                  readonly actorID: string;
                }
              | {
                  readonly kind: 'sender';
                  readonly sender: string;
                  readonly threadID?: string;
                  readonly isAbout?: true;
                };
            readonly state: 'damaged';
            readonly detail: string;
          }
      )[];
      readonly refusal: never;
    };

    // Shows what a participant has pending before you remove them from a thread.
    // effects: conversation.read-removal-preview
    readonly 'conversation.read-removal-preview': {
      readonly input: {
        // field: id of conversation.membership
        readonly membershipID: string;

        // field: id of conversation.thread
        readonly threadID: string;
      };
      readonly output: {
        readonly threadID: string;
        readonly agentID: string;
        readonly membershipID: string;
        readonly pendingActions: number;
      };
      readonly refusal:
        | {
            readonly kind: 'unknown-author';
          }
        | {
            readonly kind: 'unknown-thread';
          }
        | {
            readonly kind: 'unknown-agent';
          }
        | {
            readonly kind: 'already-participating';
          }
        | {
            readonly kind: 'unknown-share';
            readonly messageID: string;
          }
        | {
            readonly kind: 'stale-membership';
          }
        | {
            readonly kind: 'last-participant';
          }
        | {
            readonly kind: 'no-file';
            readonly fileID: string;
          }
        | {
            readonly kind: 'too-many-files';
            readonly fileID: string;
          };
    };

    // Reads the latest messages or the page before a message, oldest first.
    // effects: conversation.read-thread
    readonly 'conversation.read-thread': {
      readonly input: {
        // field: id of conversation.thread
        readonly threadID: string;
        readonly beforeMessageID?: string;
      };
      readonly output: {
        readonly thread: {
          readonly threadID: string;
          readonly membershipVersion: number;
          readonly participants: readonly {
            readonly membershipID: string;
            readonly threadID: string;
            readonly inboxID: string;
            readonly agentID: string;
            readonly model: string | null;
          }[];
          readonly subject: string;
        };
        readonly messages: readonly {
          readonly author:
            | {
                readonly kind: 'user';
              }
            | {
                readonly kind: 'agent';
                readonly agentID: string;
              }
            | {
                readonly kind: 'reminder';
                readonly reminderID: string;
              }
            | {
                readonly kind: 'feature';
                readonly feature: string;
              };
          readonly originThreadID: string | null;
          readonly scheduleID: string | null;
          readonly replyTo: string | null;
          readonly recipientMembershipIDs: readonly string[];
          readonly turnID: string | null;
          readonly sourceMessageID: string | null;
          readonly messageID: string;
          readonly atMs: number;
          readonly state?: 'fresh-start';
          readonly text: string | null;
          readonly pasted?: readonly {
            readonly start: number;
            readonly end: number;
            readonly source: 'pasted' | 'dropped';
          }[];
          readonly fileIDs?: readonly string[];
          readonly zone?: string;
          readonly writtenAtMs?: number;
          readonly session?: string;
          readonly replyAuthor?: {
            readonly name: string | null;
            readonly model: string;
          } | null;
        }[];
        readonly next: string | null;
        readonly departedParticipants?: readonly {
          readonly membershipID: string;
          readonly threadID: string;
          readonly inboxID: string;
          readonly agentID: string;
          readonly model: string | null;
        }[];
      };
      readonly refusal: {
        readonly kind: 'unknown-thread';
      };
    };

    // Returns how many times in a row agents may wake each other with messages. Use it to check the current limit before explaining why a message woke nobody. When isDamaged is true, nixie uses the default until the limit is set again with threads_set_wake_limit.
    // effects: conversation.read-wake-limit
    readonly 'conversation.read-wake-limit': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly times: number;
        readonly isDamaged: boolean;
      };
      readonly refusal: never;
    };

    // Removes an agent from a thread and stops its work there.
    // effects: conversation.remove-agent
    readonly 'conversation.remove-agent': {
      readonly input: {
        // field: id of conversation.membership
        readonly membershipID: string;

        // field: id of conversation.thread
        readonly threadID: string;
      };
      readonly output: {
        readonly threadID: string;
        readonly membershipID: string;
        readonly membershipVersion: number;
        readonly joined: false;
      };
      readonly refusal:
        | {
            readonly kind: 'unknown-author';
          }
        | {
            readonly kind: 'unknown-thread';
          }
        | {
            readonly kind: 'unknown-agent';
          }
        | {
            readonly kind: 'already-participating';
          }
        | {
            readonly kind: 'unknown-share';
            readonly messageID: string;
          }
        | {
            readonly kind: 'stale-membership';
          }
        | {
            readonly kind: 'last-participant';
          }
        | {
            readonly kind: 'no-file';
            readonly fileID: string;
          }
        | {
            readonly kind: 'too-many-files';
            readonly fileID: string;
          };
    };

    // Tries again after a turn of the conversation failed, or while it waits to try again.
    // effects: conversation.retry
    readonly 'conversation.retry': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly kind: 'retrying';
      };
      readonly refusal: never;
    };

    // Schedules a fresh thread with this message at one time or on a repeat, and returns its ID, timing and up to its next three times. Include the facts the agent needs, because each opening starts a fresh thread.
    // effects: conversation.schedule
    readonly 'conversation.schedule': {
      readonly input: {
        readonly message: string;
        readonly when:
          | {
              // field: time
              readonly at: number;
            }
          | {
              readonly schedule: {
                readonly repeat: {
                  readonly frequency:
                    | 'minutely'
                    | 'hourly'
                    | 'daily'
                    | 'weekly'
                    | 'monthly'
                    | 'yearly';
                  readonly interval?: number;
                  readonly byDay?: readonly (
                    | 'mon'
                    | 'tue'
                    | 'wed'
                    | 'thu'
                    | 'fri'
                    | 'sat'
                    | 'sun'
                    | {
                        readonly day: 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
                        readonly nth?: number;
                      }
                  )[];
                  readonly byMonthDay?: readonly number[];
                  readonly byMonth?: readonly number[];
                  readonly at?: readonly string[];
                  readonly starts?: string;
                };
                readonly hours?: {
                  readonly from: string;
                  readonly until: string;
                };
                readonly zone?: string;
                readonly catchUp?: 'once' | 'skip';
              };
            };

        // field: id of agents.agent
        readonly agentID?: string;
      };
      readonly output: {
        // field: id of conversation.schedule
        readonly scheduleID: string;
        readonly timing: string;
        readonly next: readonly number[];
      };
      readonly refusal: {
        readonly kind:
          | 'past'
          | 'unavailable'
          | 'unknown-author'
          | 'unknown-schedule'
          | 'closed'
          | 'unreadable';
        readonly sentence: string;
      };
    };

    // Posts a message to a thread at the membership version shown in the composer.
    // effects: conversation.send
    readonly 'conversation.send': {
      readonly input: {
        readonly message: string;
        readonly files?: readonly string[];

        // field: id of conversation.thread
        readonly threadID: string;
        readonly replyTo?: string;
        readonly membershipVersion: number;
        readonly pasted?: readonly {
          readonly start: number;
          readonly end: number;
          readonly source: 'pasted' | 'dropped';
        }[];
        readonly zone?: string;

        // field: time
        readonly writtenAtMs?: number;
      };
      readonly output: {
        readonly threadID: string;
        readonly messageID: string;
        readonly wakes: boolean;
        readonly wakeLimitReached: boolean;
      };
      readonly refusal:
        | {
            readonly kind: 'unknown-agent';
          }
        | {
            readonly kind: 'unknown-author';
          }
        | {
            readonly kind: 'unknown-thread';
          }
        | {
            readonly kind: 'unknown-reply';
          }
        | {
            readonly kind: 'membership-changed';
            readonly membershipVersion: number;
          }
        | {
            readonly kind: 'no-file';
            readonly fileID: string;
          }
        | {
            readonly kind: 'too-many-files';
            readonly fileID: string;
          };
    };

    // Sets how many times in a row agents may wake each other with messages. Use it when {{ owner.name }} wants to change the limit or set it again after damage. To check what is in effect, use threads_read_wake_limit.
    // effects: conversation.set-wake-limit
    readonly 'conversation.set-wake-limit': {
      readonly input: {
        readonly times: number;
      };
      readonly output: null;
      readonly refusal: never;
    };

    // Starts the conversation fresh: the next turn has the memories and none of the messages before it. A tool call from before that ends later still brings its result. Every message stays, and nothing is erased.
    // effects: conversation.start-fresh
    readonly 'conversation.start-fresh': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly kind: 'started';
      };
      readonly refusal: never;
    };

    // Stops the conversation when no send IDs are given, or cancels only the queued sends it names. A send that has begun finishes.
    // effects: conversation.stop
    readonly 'conversation.stop': {
      readonly input: {
        readonly sendIDs: readonly string[];
      };
      readonly output: {
        readonly stopped: readonly string[];
      };
      readonly refusal: never;
    };

    // Issues a code that enrols one more device within 15 minutes. Ask {{ owner.name }} to approve the card. The code appears on that card and stays hidden from you.
    // effects: devices.issue-code
    readonly 'devices.issue-code': {
      readonly input: {
        readonly clientActionID: string;
        readonly sessionKind?: 'app' | 'screen';
      };
      readonly output:
        | {
            readonly kind: 'issued';
            readonly code: string;

            // field: time
            readonly expiresAtMs: number;
          }
        | {
            readonly kind: 'reused';
          };
      readonly refusal: {
        readonly kind: 'wrong-session';
      };
    };

    // Lists signed-in devices, oldest first. isThisOne identifies the browser that requested the list and is false for every device when you ask.
    // effects: devices.list
    readonly 'devices.list': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: readonly {
        readonly sessionID: string;
        readonly sessionKind: string;
        readonly deviceName: string | null;

        // field: time
        readonly createdAtMs: number;

        // field: time
        readonly lastUsedAtMs: number;
        readonly isThisOne: boolean;
        readonly issuedOn: string | null;
        readonly lock: 'open' | 'by-user' | 'idle';
      }[];
      readonly refusal: never;
    };

    // Lists the passkeys, oldest first, with what allowed each one, when it was last used, and when it was removed.
    // effects: devices.list-passkeys
    readonly 'devices.list-passkeys': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: readonly {
        readonly passkeyID: string;
        readonly label: string | null;
        readonly isSynced: boolean;
        readonly allowedBy: 'host-code' | 'passkey';

        // field: time
        readonly addedAtMs: number;
        readonly lastUsedAtMs: number | null;
        readonly endedAtMs: number | null;
        readonly neededFor: readonly string[];
      }[];
      readonly refusal: never;
    };

    // Locks the browser that asks, in all its tabs. Opening it again takes a passkey, so it refuses while nixie has none.
    // effects: devices.lock
    readonly 'devices.lock': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: null;
      readonly refusal:
        | {
            readonly kind: 'no-passkey';
          }
        | {
            readonly kind: 'wrong-session';
          };
    };

    // Says whether the browser that asks is locked, and when it locks itself. lockNumber names this lock when you unlock it.
    // effects: devices.read-lock
    readonly 'devices.read-lock': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly isLocked: boolean;
        readonly lockNumber: number;
        readonly afterMinutes: number | null;
        readonly locksAtMs: number | null;

        // field: time
        readonly nowMs: number;
      };
      readonly refusal: {
        readonly kind: 'not-found';
      };
    };

    // Signs out a device and every device that signed in with one of its codes. Returns the names of the devices that signed out.
    // effects: devices.revoke
    readonly 'devices.revoke': {
      readonly input: {
        readonly sessionID: string;
      };
      readonly output: {
        readonly ended: readonly (string | null)[];
      };
      readonly refusal: {
        readonly kind: 'not-found';
      };
    };

    // Removes a passkey by its ID from devices.list-passkeys, so its tap proves nothing any more. It stays in the list with when it ended.
    // effects: devices.revoke-passkey
    readonly 'devices.revoke-passkey': {
      readonly input: {
        readonly passkeyID: string;
      };
      readonly output: {
        // field: time
        readonly endedAtMs: number;
      };
      readonly refusal:
        | {
            readonly kind: 'not-found';
          }
        | {
            readonly kind: 'needed';
            readonly neededFor: readonly string[];
          };
    };

    // Sets after how many minutes without a key, pointer or touch the browser that asks locks itself, or null for never.
    // effects: devices.set-auto-lock
    readonly 'devices.set-auto-lock': {
      readonly input: {
        readonly afterMinutes: number | null;
      };
      readonly output: null;
      readonly refusal: {
        readonly kind: 'wrong-session';
      };
    };

    // Signs out the device that asks, with every device that was signed in from it, and names each one signed out.
    // effects: devices.sign-out
    readonly 'devices.sign-out': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly ended: readonly (string | null)[];
      };
      readonly refusal: {
        readonly kind: 'not-found';
      };
    };

    // Lists the files that features saved, the last saved first, each with its name, type and size, when it was saved and what it was made with. Pass the next of a page as after for the page that follows. It leaves out uploads and files whose record is damaged, unless you pass file. A damaged one then has no name.
    // effects: files.list
    readonly 'files.list': {
      readonly input: {
        readonly kind?: 'image' | 'other';
        readonly feature?: string;

        // field: id of files.file
        readonly file?: string;
        readonly limit: number;
        readonly after?: number;
      };
      readonly output: {
        readonly files: readonly {
          // field: file
          readonly file: string;
          readonly name: string | null;
          readonly mediaType: string;
          readonly bytes: number;
          readonly durationMs: number | null;

          // field: time
          readonly savedAtMs: number;
          readonly feature: string;
          readonly threadID: string | null;
          readonly madeWith: {
            readonly type: string;
            readonly id: string;
          } | null;
        }[];
        readonly next: number | null;
      };
      readonly refusal: never;
    };

    // Returns the name, media type and size of a saved file. Use it to check what a file holds before you work with it. To see a picture, pass the same file ID to files_look.
    // effects: files.open
    readonly 'files.open': {
      readonly input: {
        // field: id of files.file
        readonly file: string;
      };
      readonly output: {
        readonly name: string;
        readonly mediaType: string;
        readonly bytes: number;
      };
      readonly refusal: {
        readonly kind: 'no-file' | 'damaged';
      };
    };

    // Makes room for a file you are about to send.
    // effects: files.upload
    readonly 'files.upload': {
      readonly input: {
        readonly mediaType: string;
        readonly bytes: number;
      };
      readonly output: {
        // field: file
        readonly file: string;
      };
      readonly refusal:
        | {
            readonly kind: 'wrong-type';
            readonly types: readonly string[];
          }
        | {
            readonly kind: 'too-big';
            readonly maxBytes: number;
          };
    };

    // Begins a sign-in to a Google account. Ask {{ owner.name }} to approve the card so Google's sign-in page opens in their browser.
    // effects: google.connect
    readonly 'google.connect': {
      readonly input: {
        // field: id of google.account
        readonly accountID?: string;
      };
      readonly output: {
        readonly authorizeURL: string;

        // field: time
        readonly expiresAtMs: number;
      };
      readonly refusal:
        | {
            readonly kind: 'no-web-address';
          }
        | {
            readonly kind: 'no-client';
          }
        | {
            readonly kind: 'no-account';
          }
        | {
            readonly kind: 'not-begun';
            readonly reason: string;
          };
    };

    // Forgets a Google account: ends nixie's sign-in at Google, and erases the account. Previously saved items and messages stay.
    // effects: google.forget-account
    readonly 'google.forget-account': {
      readonly input: {
        // field: id of google.account
        readonly accountID: string;
      };
      readonly output: null;
      readonly refusal: {
        readonly kind: 'no-account';
      };
    };

    // Lists the Google accounts of {{ owner.name }} that are connected, each with its ID, its address, whether it is on and works, and what it may be used for: Gmail, calendar events, the list of calendars and Drive. Use it to learn which accountID to give another Google tool.
    // effects: google.list-accounts
    readonly 'google.list-accounts': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly accounts: readonly {
          // field: id of google.account
          readonly accountID: string;

          // field: outside-text
          readonly address: string;
          readonly isOn: boolean;
          readonly state: 'working' | 'failing' | 'ended';
          readonly why: 'denied' | 'refused' | 'busy' | 'no-answer' | 'unauthorised' | null;
          readonly brokenSinceMs: number | null;
          readonly lastWorkedAtMs: number | null;
          readonly endsAtMs: number | null;
          readonly shortID: string;
          readonly permissions: Readonly<Record<string, 'granted' | 'left-out' | 'api-off'>>;
        }[];
        readonly forgotten: readonly {
          readonly googleAnswer: 'confirmed' | 'waiting' | 'refused' | 'unknown' | 'never-asked';
        }[];
      };
      readonly refusal: never;
    };

    // Reads what a Google client needs to know of nixie, and which client is set.
    // effects: google.read-setup
    readonly 'google.read-setup': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly returnURL: string | null;
        readonly origin: string | null;
        readonly clientID: string | null;
      };
      readonly refusal: never;
    };

    // Removes the OAuth client of your Google project, and erases its secret.
    // effects: google.remove-client
    readonly 'google.remove-client': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: null;
      readonly refusal:
        | {
            readonly kind: 'no-client';
          }
        | {
            readonly kind: 'client-in-use';
            readonly by: 'account' | 'sign-in' | 'removal';
          };
    };

    // Sets the Google OAuth client nixie uses for sign-in. Setting the same client replaces its secret. {{ owner.nameAtSentenceStart }} can approve it on a card. A secret pasted in chat stays in that transcript.
    // effects: google.set-client
    readonly 'google.set-client': {
      readonly input: {
        readonly clientID: string;
        readonly clientSecret: string;
      };
      readonly output: {
        readonly clientID: string;
      };
      readonly refusal: {
        readonly kind: 'client-in-use';
        readonly by: 'account' | 'sign-in' | 'removal';
      };
    };

    // Turns a Google account off. nixie sends its next request to none of its services, and keeps the sign-in and the waits.
    // effects: google.turn-off
    readonly 'google.turn-off': {
      readonly input: {
        // field: id of google.account
        readonly accountID: string;
      };
      readonly output: null;
      readonly refusal: {
        readonly kind: 'no-account';
      };
    };

    // Turns a Google account on again, with the sign-in that nixie kept.
    // effects: google.turn-on
    readonly 'google.turn-on': {
      readonly input: {
        // field: id of google.account
        readonly accountID: string;
      };
      readonly output: null;
      readonly refusal: {
        readonly kind: 'no-account';
      };
    };

    // Returns whether nixie works: one status for the whole, and each part with the reason it is not ready or a note.
    // effects: health.read
    readonly 'health.read': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly status: 'ready' | 'degraded' | 'unready';
        readonly parts: readonly (
          | {
              readonly part: string;
              readonly isReady: true;
              readonly note?: string;
            }
          | {
              readonly part: string;
              readonly isReady: false;
              readonly reason: string;
            }
        )[];
      };
      readonly refusal: never;
    };

    // Changes the models the assistant can draw with and selects the default profile.
    // effects: images.change-settings
    readonly 'images.change-settings': {
      readonly input: {
        readonly defaultProfile?: string;
        readonly profiles?: Readonly<
          Record<
            string,
            {
              readonly provider: string;
              readonly model: string;
              readonly editReferences?: number;
              readonly dollars?: {
                readonly '1024x1024': number | null;
                readonly '1536x1024': number | null;
                readonly '1024x1536': number | null;
              };
            }
          >
        >;
      };
      readonly output: null;
      readonly refusal:
        | {
            readonly kind: 'no-provider';
            readonly provider: string;
          }
        | {
            readonly kind: 'no-profile';
            readonly profile: string;
          };
    };

    // Connects an image provider or replaces its key. {{ owner.nameAtSentenceStart }} can approve it on a card. A key pasted in chat stays in that transcript.
    // effects: images.connect
    readonly 'images.connect': {
      readonly input: {
        readonly provider: string;
        readonly key: string;
      };
      readonly output: null;
      readonly refusal: {
        readonly kind: 'no-provider';
        readonly provider: string;
      };
    };

    // Disconnects an image provider, and erases its key. The pictures stay.
    // effects: images.disconnect
    readonly 'images.disconnect': {
      readonly input: {
        readonly provider: string;
      };
      readonly output: boolean;
      readonly refusal: never;
    };

    // Forgets a picture you drew, for good: the picture, its prompt and its name. Use it to remove a drawing you no longer want. It can't be undone, and what you drew from the picture stays. A picture that came from a photo or a file is for {{ owner.name }} to forget.
    // effects: images.forget
    readonly 'images.forget': {
      readonly input: {
        // field: id of images.image
        readonly imageID: string;
      };
      readonly output: {
        // field: id of images.image
        readonly imageID: string;
      };
      readonly refusal:
        | {
            readonly kind: 'no-image';

            // field: id of images.image
            readonly imageID: string;
          }
        | {
            readonly kind: 'forgotten';

            // field: id of images.image
            readonly imageID: string;
          }
        | {
            readonly kind: 'imported';

            // field: id of images.image
            readonly imageID: string;
          };
    };

    // Lists the pictures of the library, newest first, with the ID, the name, the prompt and the time of each. Use it to find a picture from earlier. To look at one, use images_read. A forgotten picture stays in the list with no name and no prompt.
    // effects: images.list
    readonly 'images.list': {
      readonly input: {
        readonly isPinned?: boolean;
        readonly isForgotten?: boolean;

        // field: id of images.image
        readonly fromImageID?: string;
        readonly limit?: number;

        // field: id of images.image
        readonly after?: string;
      };
      readonly output: {
        readonly images: readonly {
          // field: id of images.image
          readonly imageID: string;
          readonly shortID: string;
          readonly fileID: string | null;
          readonly fromImageID: string | null;
          readonly origin: 'drawn' | 'file' | 'photo';
          readonly size: string;
          readonly name: string | null;
          readonly prompt: string | null;
          readonly isPinned: boolean;
          readonly isForgotten: boolean;

          // field: time
          readonly madeAtMs: number;
        }[];
        readonly next: string | null;
      };
      readonly refusal: {
        readonly kind: 'no-image';

        // field: id of images.image
        readonly imageID: string;
      };
    };

    // Opens a saved picture with its name and prompt. A direct call shows the whole picture or enlarges a region. In a script, use await nixie.scripts.show({ file: result.picture.fileID }) to see the whole picture. To find one, use images_list.
    // effects: images.read
    readonly 'images.read': {
      readonly input: {
        // field: id of images.image
        readonly imageID: string;
        readonly region?: {
          readonly left: number;
          readonly top: number;
          readonly width: number;
          readonly height: number;
        };
      };
      readonly output: {
        // field: id of images.image
        readonly imageID: string;
        readonly shortID: string;
        readonly fromImageID: string | null;
        readonly origin: 'drawn' | 'file' | 'photo';
        readonly size: string;
        readonly name: string | null;
        readonly prompt: string | null;
        readonly isPinned: boolean;

        // field: time
        readonly madeAtMs: number;
        readonly picture: {
          // field: file
          readonly fileID: string;
          readonly region?: {
            readonly left: number;
            readonly top: number;
            readonly width: number;
            readonly height: number;
          };
        };
      };
      readonly refusal:
        | {
            readonly kind: 'no-image';

            // field: id of images.image
            readonly imageID: string;
          }
        | {
            readonly kind: 'forgotten';

            // field: id of images.image
            readonly imageID: string;
            readonly fromImageID: string | null;
          };
    };

    // Reads the profiles that draw pictures, their prices, and which provider has a key.
    // effects: images.read-settings
    readonly 'images.read-settings': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly defaultProfile: string;
        readonly profiles: Readonly<
          Record<
            string,
            {
              readonly provider: string;
              readonly model: string;
              readonly editReferences?: number;
              readonly dollars?: {
                readonly '1024x1024': number | null;
                readonly '1536x1024': number | null;
                readonly '1024x1536': number | null;
              };
            }
          >
        >;
        readonly providers: readonly {
          readonly id: string;
          readonly name: string;
          readonly isConnected: boolean;
          readonly models?: readonly {
            readonly model: string;
            readonly name: string;
            readonly description: string;
            readonly generate: boolean;
            readonly edit: boolean;
            readonly maxReferences: number;
            readonly dollars: {
              readonly '1024x1024': number | null;
              readonly '1536x1024': number | null;
              readonly '1024x1536': number | null;
            };
            readonly includedReferences?: number;
            readonly extraReference?: number;
            readonly aspectRatios?: readonly string[];
            readonly resolutions?: Readonly<Record<string, number | null>>;
            readonly promptLimit?: number;
            readonly canvas?: boolean;
          }[];
        }[];
      };
      readonly refusal: never;
    };

    // Edits a shared prompt or one agent’s persona or instructions and returns the new version. Use it for guidance that applies each turn. Use instructions_render to see a draft in context before saving it. Read the text and its version with instructions_read first. The change holds from the next turn on. Each text can hold up to 1,048,576 characters.
    // effects: instructions.edit
    readonly 'instructions.edit': {
      readonly input: {
        readonly prompt: string;

        // field: id of agents.agent
        readonly agentID?: string;
        readonly part?: string;
        readonly version: number | null;
        readonly body?: string;
        readonly changes?: readonly {
          readonly find: string;
          readonly replace: string;
          readonly all?: boolean;
        }[];
        readonly append?: string;
        readonly reset?: true;
        readonly reason?: string;
      };
      readonly output: {
        readonly version: number;
        readonly issues: readonly {
          readonly path: readonly string[];
          readonly message: string;
        }[];
      };
      readonly refusal:
        | {
            readonly kind: 'stale';
            readonly current: number | null;
          }
        | {
            readonly kind: 'unchanged';
          }
        | {
            readonly kind: 'no-match';
            readonly change: number;
          }
        | {
            readonly kind: 'many-matches';
            readonly change: number;
            readonly count: number;
          }
        | {
            readonly kind: 'too-long';
          }
        | {
            readonly kind: 'issues';
            readonly issues: readonly {
              readonly path: readonly string[];
              readonly message: string;
            }[];
          }
        | {
            readonly kind: 'damaged';
            readonly detail: string;
          };
    };

    // Lists the prompts that say how you work, each with its version, whether the words {{ owner.name }} approved are in use, and what became of its safety part. Use it to find the name of a prompt before you read it with instructions_read. The persona is always there, so it is not in the list.
    // effects: instructions.list
    readonly 'instructions.list': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly prompts: readonly {
          readonly prompt: string;
          readonly version: number | null;
          readonly isHere: boolean;
          readonly isUsed: boolean;
          readonly safety: 'built-in' | 'replaced' | 'left-out' | null;
        }[];
        readonly selection?: {
          readonly defaultAgentID: string | null;
          readonly agents: readonly {
            readonly agentID: string;
            readonly name: string;
            readonly threads: readonly {
              readonly threadID: string;
              readonly name: string;
            }[];
          }[];
        };
      };
      readonly refusal: never;
    };

    // Says what an edit of a prompt would do to its safety part, without changing the prompt.
    // effects: instructions.preview
    readonly 'instructions.preview': {
      readonly input: {
        readonly prompt: string;
        readonly agentID?: string;
        readonly part?: string;
        readonly version: number | null;
        readonly body?: string;
        readonly changes?: readonly {
          readonly find: string;
          readonly replace: string;
          readonly all?: boolean;
        }[];
        readonly append?: string;
        readonly reset?: true;
        readonly reason?: string;
      };
      readonly output: {
        readonly safety: string | null;
      };
      readonly refusal: never;
    };

    // Reads a shared prompt or one agent’s persona or instructions and returns its text and version. For a shared prompt, it shows each built-in part, any saved replacement and the values the part can name. Use it before instructions_edit, or when {{ owner.name }} asks how an agent is told to behave. A part may name the values listed with it, in double curly braces, and no others.
    // effects: instructions.read
    readonly 'instructions.read': {
      readonly input: {
        readonly prompt: string;

        // field: id of agents.agent
        readonly agentID?: string;
        readonly version?: number;
      };
      readonly output:
        | {
            readonly prompt: 'persona' | 'instructions';
            readonly version: number | null;

            // field: owner-text
            readonly text: string;
          }
        | {
            readonly prompt: string;
            readonly version: number | null;
            readonly isUsed: boolean;
            readonly issues: readonly {
              readonly path: readonly string[];
              readonly message: string;
            }[];
            readonly safety: 'built-in' | 'replaced' | 'left-out' | null;
            readonly parts: readonly {
              readonly builtIn: string | null;
              readonly yours: string | null;
              readonly values: readonly string[];
              readonly name: string;
            }[];
            readonly template: {
              readonly builtIn: string | null;
              readonly yours: string | null;
              readonly values: readonly string[];
            };
          };
      readonly refusal:
        | {
            readonly kind: 'no-agent';
          }
        | {
            readonly kind: 'no-prompt';
            readonly prompts: readonly string[];
          }
        | {
            readonly kind: 'no-version';
            readonly current: number | null;
          };
    };

    // Renders the full system prompt for one agent and returns its sources, available tools and warnings. Use it to see how an edit will read before saving it with instructions_edit. Compare threads using the same draft to see what changes with the audience and tools.
    // effects: instructions.render
    readonly 'instructions.render': {
      readonly input: {
        // field: id of agents.agent
        readonly agentID: string;

        // field: id of conversation.thread
        readonly threadID?: string;
        readonly draft?:
          | {
              readonly prompt: string;
              readonly part?: string;
              readonly version: number | null;
              readonly body?: string;
              readonly changes?: readonly {
                readonly find: string;
                readonly replace: string;
                readonly all?: boolean;
              }[];
              readonly append?: string;
              readonly reset?: true;
            }
          | {
              readonly version: number | null;
              readonly instructions: string;
            };
      };
      readonly output: {
        readonly system: string;
        readonly parts: readonly {
          readonly id: string;
          readonly section: 'shared' | 'agent' | 'thread';
          readonly text: string;
          readonly source:
            | 'built-in'
            | 'saved'
            | 'draft'
            | 'profile'
            | 'generated'
            | 'distribution';
          readonly affects: 'every-agent' | 'this-agent' | 'this-thread';
          readonly editable: boolean;
          readonly leftOut: string | null;
        }[];
        readonly tools: readonly {
          readonly name: string;
          readonly description: string;
        }[];
        readonly warnings: readonly string[];
        readonly versions: readonly {
          readonly prompt: string;
          readonly itemID: string | null;
          readonly version: number;
        }[];
      };
      readonly refusal: {
        readonly kind: 'unavailable' | 'draft';
        readonly message: string;
      };
    };

    // Returns each saved version of a prompt, oldest first, with who made it, when and why. Use it to find a version before reading older text with instructions_read. It returns no version for built-in text that has never been edited.
    // effects: instructions.versions
    readonly 'instructions.versions': {
      readonly input: {
        readonly prompt: string;

        // field: id of agents.agent
        readonly agentID?: string;
      };
      readonly output: {
        readonly versions: readonly {
          readonly version: number;

          // field: time
          readonly atMs: number;
          readonly actorID: string;
          readonly reason: string | null;
          readonly isForgotten: boolean;
        }[];
      };
      readonly refusal:
        | {
            readonly kind: 'no-agent';
          }
        | {
            readonly kind: 'no-prompt';
            readonly prompts: readonly string[];
          }
        | {
            readonly kind: 'no-version';
            readonly current: number | null;
          };
    };

    // Lists the actions taken for {{ owner.name }}, a page at a time, each with a summary where it has one, who asked, why it was allowed or refused, what it read and how it ended. Use it when {{ owner.name }} asks what was done or why, so you answer from the record and not from what you remember. The summary can be null, such as for an action that was denied or stopped, only read something or was forgotten. What {{ owner.name }} only looked at is left out.
    // effects: kernel.activity
    readonly 'kernel.activity': {
      readonly input: {
        readonly afterSeq?: number;
        readonly newestFirst?: true;
        readonly beforeSeq?: number;
        readonly limit?: number;

        // field: time
        readonly fromMs?: number;

        // field: time
        readonly toMs?: number;
        readonly state?: 'open';

        // field: id of kernel.action
        readonly actionID?: string;

        // field: subject
        readonly about?: {
          readonly type: string;
          readonly id: string;
        };
        readonly query?: string;
      };
      readonly output: {
        readonly records: readonly {
          readonly id: string;
          readonly shortID: string;
          readonly operation: string;
          readonly summary: {
            // field: outside-text
            readonly sentence: string;
            readonly fields: readonly {
              // field: outside-text
              readonly label: string;

              // field: outside-text
              readonly value: string;
            }[];
          } | null;
          readonly actorID: string;
          readonly cause: readonly {
            readonly type: string;
            readonly id: string;
          }[];

          // field: time
          readonly atMs: number;
          readonly rulings: readonly {
            readonly check: 'new' | 'answer' | 'attempt';
            readonly phase: 'before-prepare' | 'commit';
            readonly ruling:
              | {
                  readonly kind: 'allow';
                  readonly reason: {
                    // field: outside-text
                    readonly text: string;
                    readonly credits: readonly {
                      readonly item: {
                        readonly type: string;
                        readonly id: string;
                      };
                      readonly version: number;
                    }[];
                    readonly detail?: unknown;
                  };
                }
              | {
                  readonly kind: 'deny';
                  readonly reason: {
                    // field: outside-text
                    readonly text: string;
                    readonly credits: readonly {
                      readonly item: {
                        readonly type: string;
                        readonly id: string;
                      };
                      readonly version: number;
                    }[];
                    readonly detail?: unknown;
                  };
                }
              | {
                  readonly kind: 'ask';
                  readonly reason: {
                    // field: outside-text
                    readonly text: string;
                    readonly credits: readonly {
                      readonly item: {
                        readonly type: string;
                        readonly id: string;
                      };
                      readonly version: number;
                    }[];
                    readonly detail?: unknown;
                  };

                  // field: time
                  readonly expiresAtMs?: number;
                };

            // field: time
            readonly atMs: number;
          }[];
          readonly reads: readonly {
            readonly type: string;
            readonly id: string;
          }[];
          readonly sources: readonly {
            readonly type: string;
            readonly id: string;
          }[];
          readonly result:
            | 'done'
            | 'refused'
            | 'denied'
            | 'rejected'
            | 'asked'
            | 'withdrawn'
            | 'expired'
            | 'sending'
            | 'sent'
            | 'invalid'
            | 'unreachable'
            | 'revoked'
            | 'failed'
            | 'stopped'
            | 'diverged'
            | 'preparing';
          readonly earlierShortID?: string;
          readonly sends: readonly {
            readonly sendID: string;
            readonly outcome: 'done' | 'failed' | 'unknown' | 'abandoned' | 'pending';
            readonly state?: 'queued' | 'waiting-answer' | 'attempting' | 'working';
            readonly mayHaveGone?: true;
            readonly tooLate?: true;
          }[];
        }[];
        readonly nextAfterSeq: number;
        readonly nextBeforeSeq: number | null;
        readonly hasMore: boolean;
        readonly isStoppedEarly: boolean;
      };
      readonly refusal: never;
    };

    // Lists everyone nixie acts for, ordered by role, then each actor added later, retired ones included. Each has its actor ID and label, with a role for the first kind and a state for the second. Use it to name who asked for an action or proposal that gives you an actor ID.
    // effects: kernel.actors
    readonly 'kernel.actors': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: readonly {
        readonly id: string;
        readonly label: string;
        readonly role?: string;
        readonly state?: 'active' | 'retired';
      }[];
      readonly refusal: never;
    };

    // Answers a question nixie asked about an action, and returns what the answer did with the result of the action it ran. Approve or reject a held action, or choose retry, happened or drop for a send whose outcome is unknown. Pass the description version you saw; when the question changed since, the answer comes back stale with the current description and runs nothing. Edits change only the fields the description marks editable. To list the open questions, use kernel.questions.
    // effects: kernel.answer
    readonly 'kernel.answer': {
      readonly input: {
        readonly questionID: string;
        readonly choice: string;
        readonly seenDescriptionVersion: string | null;
        readonly edits?: readonly {
          readonly path: readonly (string | number)[];
          readonly value: unknown;
        }[];
        readonly note?: string;
        readonly laterUntilMs?: number;
      };
      readonly output:
        | {
            readonly kind: 'answered';
            readonly result:
              | {
                  readonly kind: 'done';
                  readonly actionID: string;
                  readonly value: unknown;
                  readonly sources?: readonly {
                    readonly type: string;
                    readonly id: string;
                  }[];
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'refused';
                  readonly actionID: string;
                  readonly refusal: unknown;
                  readonly sentence?: string;
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'denied';
                  readonly actionID: string;
                  readonly reason: {
                    readonly text: string;
                    readonly credits: readonly {
                      readonly item: {
                        readonly type: string;
                        readonly id: string;
                      };
                      readonly version: number;
                    }[];
                    readonly detail?: unknown;
                  };
                  readonly canRetry?: true;
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'rejected';
                  readonly actionID: string;
                  readonly byActorID: string;
                  readonly note?: string;
                  readonly earlierShortID?: string;
                }
              | {
                  readonly kind: 'asked';
                  readonly actionID: string;
                  readonly questionID: string;
                  readonly shortID: string;
                  readonly reason?: {
                    readonly text: string;
                    readonly credits: readonly {
                      readonly item: {
                        readonly type: string;
                        readonly id: string;
                      };
                      readonly version: number;
                    }[];
                    readonly detail?: unknown;
                  };
                }
              | {
                  readonly kind: 'withdrawn';
                  readonly actionID: string;
                  readonly by:
                    | {
                        readonly kind: 'stop';
                        readonly cause: {
                          readonly type: string;
                          readonly id: string;
                        };
                      }
                    | {
                        readonly kind: 'forget';
                        readonly subject: {
                          readonly type: string;
                          readonly id: string;
                        };
                      }
                    | {
                        readonly kind: 'asker';
                      }
                    | {
                        readonly kind: 'changed';
                        readonly subject: {
                          readonly type: string;
                          readonly id: string;
                        };
                      };
                }
              | {
                  readonly kind: 'expired';
                  readonly actionID: string;
                  readonly source: 'operation' | 'policy';
                }
              | {
                  readonly kind: 'sending';
                  readonly actionID: string;
                  readonly sendID: string;
                  readonly sources?: readonly {
                    readonly type: string;
                    readonly id: string;
                  }[];
                  readonly heldBy?: readonly {
                    readonly subject: {
                      readonly type: string;
                      readonly id: string;
                    };
                    readonly reason: string;

                    // field: time
                    readonly sinceMs: number;
                  }[];
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'sent';
                  readonly actionID: string;
                  readonly outcome:
                    | {
                        readonly kind: 'done';
                        readonly sent: unknown;
                        readonly confirmedBy: string | null;
                      }
                    | {
                        readonly kind: 'failed';
                        readonly reason: string;
                        readonly tooLate?: true;
                        readonly mayHaveGone?: true;
                      }
                    | {
                        readonly kind: 'unknown';
                        readonly attempts: number;
                      }
                    | {
                        readonly kind: 'abandoned';
                        readonly by: 'owner' | 'forget' | 'ruling' | 'stop';
                        readonly mayHaveGone?: true;
                      };
                  readonly sources?: readonly {
                    readonly type: string;
                    readonly id: string;
                  }[];
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'invalid';
                  readonly issues: readonly {
                    readonly path: readonly (string | number)[];
                    readonly message: string;
                    readonly code?: string;
                  }[];
                }
              | {
                  readonly kind: 'unreachable';
                  readonly operation: string;
                }
              | {
                  readonly kind: 'revoked';
                  readonly cause: {
                    readonly type: string;
                    readonly id: string;
                  };
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'failed';
                  readonly actionID: string;
                  readonly reason: string;
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'stopped';
                  readonly hasBegun: boolean;
                }
              | {
                  readonly kind: 'diverged';
                  readonly operation: string;
                  readonly once: string;
                };
          }
        | {
            readonly kind: 'not-run';
            readonly result:
              | {
                  readonly kind: 'done';
                  readonly actionID: string;
                  readonly value: unknown;
                  readonly sources?: readonly {
                    readonly type: string;
                    readonly id: string;
                  }[];
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'refused';
                  readonly actionID: string;
                  readonly refusal: unknown;
                  readonly sentence?: string;
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'denied';
                  readonly actionID: string;
                  readonly reason: {
                    readonly text: string;
                    readonly credits: readonly {
                      readonly item: {
                        readonly type: string;
                        readonly id: string;
                      };
                      readonly version: number;
                    }[];
                    readonly detail?: unknown;
                  };
                  readonly canRetry?: true;
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'rejected';
                  readonly actionID: string;
                  readonly byActorID: string;
                  readonly note?: string;
                  readonly earlierShortID?: string;
                }
              | {
                  readonly kind: 'asked';
                  readonly actionID: string;
                  readonly questionID: string;
                  readonly shortID: string;
                  readonly reason?: {
                    readonly text: string;
                    readonly credits: readonly {
                      readonly item: {
                        readonly type: string;
                        readonly id: string;
                      };
                      readonly version: number;
                    }[];
                    readonly detail?: unknown;
                  };
                }
              | {
                  readonly kind: 'withdrawn';
                  readonly actionID: string;
                  readonly by:
                    | {
                        readonly kind: 'stop';
                        readonly cause: {
                          readonly type: string;
                          readonly id: string;
                        };
                      }
                    | {
                        readonly kind: 'forget';
                        readonly subject: {
                          readonly type: string;
                          readonly id: string;
                        };
                      }
                    | {
                        readonly kind: 'asker';
                      }
                    | {
                        readonly kind: 'changed';
                        readonly subject: {
                          readonly type: string;
                          readonly id: string;
                        };
                      };
                }
              | {
                  readonly kind: 'expired';
                  readonly actionID: string;
                  readonly source: 'operation' | 'policy';
                }
              | {
                  readonly kind: 'sending';
                  readonly actionID: string;
                  readonly sendID: string;
                  readonly sources?: readonly {
                    readonly type: string;
                    readonly id: string;
                  }[];
                  readonly heldBy?: readonly {
                    readonly subject: {
                      readonly type: string;
                      readonly id: string;
                    };
                    readonly reason: string;

                    // field: time
                    readonly sinceMs: number;
                  }[];
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'sent';
                  readonly actionID: string;
                  readonly outcome:
                    | {
                        readonly kind: 'done';
                        readonly sent: unknown;
                        readonly confirmedBy: string | null;
                      }
                    | {
                        readonly kind: 'failed';
                        readonly reason: string;
                        readonly tooLate?: true;
                        readonly mayHaveGone?: true;
                      }
                    | {
                        readonly kind: 'unknown';
                        readonly attempts: number;
                      }
                    | {
                        readonly kind: 'abandoned';
                        readonly by: 'owner' | 'forget' | 'ruling' | 'stop';
                        readonly mayHaveGone?: true;
                      };
                  readonly sources?: readonly {
                    readonly type: string;
                    readonly id: string;
                  }[];
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'invalid';
                  readonly issues: readonly {
                    readonly path: readonly (string | number)[];
                    readonly message: string;
                    readonly code?: string;
                  }[];
                }
              | {
                  readonly kind: 'unreachable';
                  readonly operation: string;
                }
              | {
                  readonly kind: 'revoked';
                  readonly cause: {
                    readonly type: string;
                    readonly id: string;
                  };
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'failed';
                  readonly actionID: string;
                  readonly reason: string;
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'stopped';
                  readonly hasBegun: boolean;
                }
              | {
                  readonly kind: 'diverged';
                  readonly operation: string;
                  readonly once: string;
                };
          }
        | {
            readonly kind: 'held';
            readonly by: readonly {
              readonly subject: {
                readonly type: string;
                readonly id: string;
              };
              readonly reason: string;

              // field: time
              readonly sinceMs: number;
            }[];
          }
        | {
            readonly kind: 'later';

            // field: time
            readonly untilMs: number;
          }
        | {
            readonly kind: 'stale';
            readonly current: {
              readonly sentence: string;
              readonly fields: readonly (
                | {
                    readonly label: string;
                    readonly value: string;
                    readonly edit?:
                      | {
                          readonly path: readonly (string | number)[];
                          readonly clears?: readonly (readonly (string | number)[])[];
                          readonly kind: 'text' | 'time' | 'list';
                        }
                      | {
                          readonly path: readonly (string | number)[];
                          readonly clears?: readonly (readonly (string | number)[])[];
                          readonly kind: 'schema';
                          readonly schema: Readonly<Record<string, unknown>>;
                        };
                  }
                | {
                    readonly label: string;
                    readonly edit:
                      | {
                          readonly path: readonly (string | number)[];
                          readonly clears?: readonly (readonly (string | number)[])[];
                          readonly kind: 'text' | 'time' | 'list';
                        }
                      | {
                          readonly path: readonly (string | number)[];
                          readonly clears?: readonly (readonly (string | number)[])[];
                          readonly kind: 'schema';
                          readonly schema: Readonly<Record<string, unknown>>;
                        };
                  }
                | {
                    readonly label: string;
                    readonly html: string;
                  }
                | {
                    readonly label: string;
                    readonly file: {
                      readonly type: string;
                      readonly id: string;
                    };
                    readonly point?: {
                      readonly x: number;
                      readonly y: number;
                    };
                    readonly facts?: {
                      readonly name: string;
                      readonly type: string;
                    };
                  }
              )[];
              readonly approveLabel?: string;
            };
          }
        | {
            readonly kind: 'closed';
            readonly state:
              | {
                  readonly kind: 'answered';
                  readonly byActorID: string;
                  readonly choice: string;

                  // field: time
                  readonly atMs: number;
                  readonly presence: {
                    readonly transport: string;
                    readonly evidence: unknown;
                  } | null;
                  readonly answeredFrom: {
                    readonly type: string;
                    readonly id: string;
                  } | null;
                }
              | {
                  readonly kind: 'withdrawn';
                  readonly by:
                    | {
                        readonly kind: 'stop';
                        readonly cause: {
                          readonly type: string;
                          readonly id: string;
                        };
                      }
                    | {
                        readonly kind: 'forget';
                        readonly subject: {
                          readonly type: string;
                          readonly id: string;
                        };
                      }
                    | {
                        readonly kind: 'asker';
                      }
                    | {
                        readonly kind: 'changed';
                        readonly subject: {
                          readonly type: string;
                          readonly id: string;
                        };
                      };

                  // field: time
                  readonly atMs: number;
                }
              | {
                  readonly kind: 'expired';
                  readonly source: 'operation' | 'policy';

                  // field: time
                  readonly atMs: number;
                };
            readonly result:
              | {
                  readonly kind: 'done';
                  readonly actionID: string;
                  readonly value: unknown;
                  readonly sources?: readonly {
                    readonly type: string;
                    readonly id: string;
                  }[];
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'refused';
                  readonly actionID: string;
                  readonly refusal: unknown;
                  readonly sentence?: string;
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'denied';
                  readonly actionID: string;
                  readonly reason: {
                    readonly text: string;
                    readonly credits: readonly {
                      readonly item: {
                        readonly type: string;
                        readonly id: string;
                      };
                      readonly version: number;
                    }[];
                    readonly detail?: unknown;
                  };
                  readonly canRetry?: true;
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'rejected';
                  readonly actionID: string;
                  readonly byActorID: string;
                  readonly note?: string;
                  readonly earlierShortID?: string;
                }
              | {
                  readonly kind: 'asked';
                  readonly actionID: string;
                  readonly questionID: string;
                  readonly shortID: string;
                  readonly reason?: {
                    readonly text: string;
                    readonly credits: readonly {
                      readonly item: {
                        readonly type: string;
                        readonly id: string;
                      };
                      readonly version: number;
                    }[];
                    readonly detail?: unknown;
                  };
                }
              | {
                  readonly kind: 'withdrawn';
                  readonly actionID: string;
                  readonly by:
                    | {
                        readonly kind: 'stop';
                        readonly cause: {
                          readonly type: string;
                          readonly id: string;
                        };
                      }
                    | {
                        readonly kind: 'forget';
                        readonly subject: {
                          readonly type: string;
                          readonly id: string;
                        };
                      }
                    | {
                        readonly kind: 'asker';
                      }
                    | {
                        readonly kind: 'changed';
                        readonly subject: {
                          readonly type: string;
                          readonly id: string;
                        };
                      };
                }
              | {
                  readonly kind: 'expired';
                  readonly actionID: string;
                  readonly source: 'operation' | 'policy';
                }
              | {
                  readonly kind: 'sending';
                  readonly actionID: string;
                  readonly sendID: string;
                  readonly sources?: readonly {
                    readonly type: string;
                    readonly id: string;
                  }[];
                  readonly heldBy?: readonly {
                    readonly subject: {
                      readonly type: string;
                      readonly id: string;
                    };
                    readonly reason: string;

                    // field: time
                    readonly sinceMs: number;
                  }[];
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'sent';
                  readonly actionID: string;
                  readonly outcome:
                    | {
                        readonly kind: 'done';
                        readonly sent: unknown;
                        readonly confirmedBy: string | null;
                      }
                    | {
                        readonly kind: 'failed';
                        readonly reason: string;
                        readonly tooLate?: true;
                        readonly mayHaveGone?: true;
                      }
                    | {
                        readonly kind: 'unknown';
                        readonly attempts: number;
                      }
                    | {
                        readonly kind: 'abandoned';
                        readonly by: 'owner' | 'forget' | 'ruling' | 'stop';
                        readonly mayHaveGone?: true;
                      };
                  readonly sources?: readonly {
                    readonly type: string;
                    readonly id: string;
                  }[];
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'invalid';
                  readonly issues: readonly {
                    readonly path: readonly (string | number)[];
                    readonly message: string;
                    readonly code?: string;
                  }[];
                }
              | {
                  readonly kind: 'unreachable';
                  readonly operation: string;
                }
              | {
                  readonly kind: 'revoked';
                  readonly cause: {
                    readonly type: string;
                    readonly id: string;
                  };
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'failed';
                  readonly actionID: string;
                  readonly reason: string;
                  readonly edits?: readonly {
                    readonly path: readonly (string | number)[];
                    readonly label: string;
                    readonly value: unknown;
                  }[];
                }
              | {
                  readonly kind: 'stopped';
                  readonly hasBegun: boolean;
                }
              | {
                  readonly kind: 'diverged';
                  readonly operation: string;
                  readonly once: string;
                }
              | null;
          }
        | {
            readonly kind: 'invalid-edit';
            readonly issues: readonly {
              readonly path: readonly (string | number)[];
              readonly message: string;
              readonly code?: string;
            }[];
          }
        | {
            readonly kind: 'unknown';
            readonly questionID: string;
          };
      readonly refusal: never;
    };

    // Forgets one subject and its history. Use it when {{ owner.name }} asks nixie to forget something. It returns how many events it erased. Other items and earlier conversations stay. You cannot undo this.
    // effects: kernel.forget
    readonly 'kernel.forget': {
      readonly input: {
        // field: subject
        readonly subject: {
          readonly type: string;
          readonly id: string;
        };
      };
      readonly output: {
        readonly erasedEvents: number;
      };
      readonly refusal:
        | {
            readonly code: 'unknown-subject' | 'kept-by-nixie';
            readonly subject: {
              readonly type: string;
              readonly id: string;
            };
          }
        | {
            readonly code: 'never-forgotten';
            readonly subject: {
              readonly type: string;
              readonly id: string;
            };
            readonly endedBy: string;
          };
    };

    // Records that a question's card was on screen, so whoever asked can tell it was seen. Only the first time counts.
    // effects: kernel.mark-seen
    readonly 'kernel.mark-seen': {
      readonly input: {
        readonly questionID: string;
      };
      readonly output: null;
      readonly refusal: never;
    };

    // Pauses nixie: no approved action starts, nothing more is sent and no background work runs until it is resumed. Messages still arrive, and what has begun ends on its own. Before pausing everything, tell {{ owner.name }} to resume from the page. Chat stops responding while nixie is paused. Name one subject to hold only the approved actions and sends that belong to it or use it. A second pause changes nothing.
    // effects: kernel.pause
    readonly 'kernel.pause': {
      readonly input: {
        // field: subject
        readonly only?: {
          readonly type: string;
          readonly id: string;
        };
      };
      readonly output: null;
      readonly refusal: {
        readonly code: 'unknown-subject';
        readonly subject: {
          readonly type: string;
          readonly id: string;
        };
      };
    };

    // Lists every proposal waiting for {{ owner.name }}, with its card text, tool, asker, whether it was seen and when it expires. Use it before proposing something that may already be waiting. To take back one you made, pass its shortID to proposals_withdraw. Only {{ owner.name }} can answer a proposal.
    // effects: kernel.questions
    readonly 'kernel.questions': {
      readonly input: {
        // field: id of kernel.question
        readonly questionID?: string;

        // field: subject
        readonly cause?: {
          readonly type: string;
          readonly id: string;
        };
        readonly state?: 'open' | 'answered' | 'withdrawn' | 'expired';
        readonly by?: 'me' | 'others';
        readonly tool?: string;
      };
      readonly output: readonly {
        readonly id: string;
        readonly shortID: string;
        readonly actionID: string;
        readonly operation: string;
        readonly actorID: string;
        readonly cause: readonly {
          readonly type: string;
          readonly id: string;
        }[];
        readonly reason:
          | {
              readonly kind: 'ruling';
              readonly reason: {
                readonly text: string;
                readonly credits: readonly {
                  readonly item: {
                    readonly type: string;
                    readonly id: string;
                  };
                  readonly version: number;
                }[];
                readonly detail?: unknown;
              };
              readonly sendID: string | null;
            }
          | {
              readonly kind: 'unknown-send';
              readonly sendID: string;
              readonly attempts: number;
              readonly why:
                | 'unknown-streak'
                | 'no-retry'
                | 'key-expired'
                | 'probe-unknown'
                | 'retries-exhausted'
                | 'intent-missing'
                | 'attempt-closed'
                | 'operation-gone'
                | 'refused'
                | 'restored';
              readonly probes: readonly {
                readonly found: 'landed' | 'missing' | 'working' | 'unknown';

                // field: time
                readonly atMs: number;
              }[];
            };
        readonly choices: readonly {
          readonly choice: string;
          readonly label: string;
          readonly takesEdits?: boolean;
        }[];
        readonly description:
          | {
              readonly kind: 'drawn';
              readonly value: {
                readonly sentence: string;
                readonly fields: readonly (
                  | {
                      readonly label: string;
                      readonly value: string;
                      readonly edit?:
                        | {
                            readonly path: readonly (string | number)[];
                            readonly clears?: readonly (readonly (string | number)[])[];
                            readonly kind: 'text' | 'time' | 'list';
                          }
                        | {
                            readonly path: readonly (string | number)[];
                            readonly clears?: readonly (readonly (string | number)[])[];
                            readonly kind: 'schema';
                            readonly schema: Readonly<Record<string, unknown>>;
                          };
                    }
                  | {
                      readonly label: string;
                      readonly edit:
                        | {
                            readonly path: readonly (string | number)[];
                            readonly clears?: readonly (readonly (string | number)[])[];
                            readonly kind: 'text' | 'time' | 'list';
                          }
                        | {
                            readonly path: readonly (string | number)[];
                            readonly clears?: readonly (readonly (string | number)[])[];
                            readonly kind: 'schema';
                            readonly schema: Readonly<Record<string, unknown>>;
                          };
                    }
                  | {
                      readonly label: string;
                      readonly html: string;
                    }
                  | {
                      readonly label: string;
                      readonly file: {
                        readonly type: string;
                        readonly id: string;
                      };
                      readonly point?: {
                        readonly x: number;
                        readonly y: number;
                      };
                      readonly facts?: {
                        readonly name: string;
                        readonly type: string;
                      };
                    }
                )[];
                readonly approveLabel?: string;
              };
              readonly version: string;
            }
          | {
              readonly kind: 'failed';
            };
        readonly raisedAtMs: number;
        readonly askedAtMs: number;
        readonly expiry: {
          // field: time
          readonly atMs: number;
          readonly source: 'operation' | 'policy';
        } | null;
        readonly laterUntilMs: number | null;
        readonly state:
          | {
              readonly kind: 'open';
            }
          | {
              readonly kind: 'answered';
              readonly byActorID: string;
              readonly choice: string;

              // field: time
              readonly atMs: number;
              readonly presence: {
                readonly transport: string;
                readonly evidence: unknown;
              } | null;
              readonly answeredFrom: {
                readonly type: string;
                readonly id: string;
              } | null;
            }
          | {
              readonly kind: 'withdrawn';
              readonly by:
                | {
                    readonly kind: 'stop';
                    readonly cause: {
                      readonly type: string;
                      readonly id: string;
                    };
                  }
                | {
                    readonly kind: 'forget';
                    readonly subject: {
                      readonly type: string;
                      readonly id: string;
                    };
                  }
                | {
                    readonly kind: 'asker';
                  }
                | {
                    readonly kind: 'changed';
                    readonly subject: {
                      readonly type: string;
                      readonly id: string;
                    };
                  };

              // field: time
              readonly atMs: number;
            }
          | {
              readonly kind: 'expired';
              readonly source: 'operation' | 'policy';

              // field: time
              readonly atMs: number;
            };
        readonly tool?: string;
        readonly seenAtMs?: number | null;
      }[];
      readonly refusal: never;
    };

    // Reads what one past action was given and what it returned. Secret fields show a mark. result is null while the action has not ended. A result that expired or was forgotten reads as failed, and says which. input holds the edit when {{ owner.name }} edited the action, and says when it was forgotten or is damaged.
    // effects: kernel.result
    readonly 'kernel.result': {
      readonly input: {
        // field: id of kernel.action
        readonly actionID: string;
      };
      readonly output: {
        readonly result:
          | {
              readonly kind: 'done';
              readonly actionID: string;
              readonly value: unknown;
              readonly sources?: readonly {
                readonly type: string;
                readonly id: string;
              }[];
              readonly edits?: readonly {
                readonly path: readonly (string | number)[];
                readonly label: string;
                readonly value: unknown;
              }[];
            }
          | {
              readonly kind: 'refused';
              readonly actionID: string;
              readonly refusal: unknown;
              readonly sentence?: string;
              readonly edits?: readonly {
                readonly path: readonly (string | number)[];
                readonly label: string;
                readonly value: unknown;
              }[];
            }
          | {
              readonly kind: 'denied';
              readonly actionID: string;
              readonly reason: {
                readonly text: string;
                readonly credits: readonly {
                  readonly item: {
                    readonly type: string;
                    readonly id: string;
                  };
                  readonly version: number;
                }[];
                readonly detail?: unknown;
              };
              readonly canRetry?: true;
              readonly edits?: readonly {
                readonly path: readonly (string | number)[];
                readonly label: string;
                readonly value: unknown;
              }[];
            }
          | {
              readonly kind: 'rejected';
              readonly actionID: string;
              readonly byActorID: string;
              readonly note?: string;
              readonly earlierShortID?: string;
            }
          | {
              readonly kind: 'asked';
              readonly actionID: string;
              readonly questionID: string;
              readonly shortID: string;
              readonly reason?: {
                readonly text: string;
                readonly credits: readonly {
                  readonly item: {
                    readonly type: string;
                    readonly id: string;
                  };
                  readonly version: number;
                }[];
                readonly detail?: unknown;
              };
            }
          | {
              readonly kind: 'withdrawn';
              readonly actionID: string;
              readonly by:
                | {
                    readonly kind: 'stop';
                    readonly cause: {
                      readonly type: string;
                      readonly id: string;
                    };
                  }
                | {
                    readonly kind: 'forget';
                    readonly subject: {
                      readonly type: string;
                      readonly id: string;
                    };
                  }
                | {
                    readonly kind: 'asker';
                  }
                | {
                    readonly kind: 'changed';
                    readonly subject: {
                      readonly type: string;
                      readonly id: string;
                    };
                  };
            }
          | {
              readonly kind: 'expired';
              readonly actionID: string;
              readonly source: 'operation' | 'policy';
            }
          | {
              readonly kind: 'sending';
              readonly actionID: string;
              readonly sendID: string;
              readonly sources?: readonly {
                readonly type: string;
                readonly id: string;
              }[];
              readonly heldBy?: readonly {
                readonly subject: {
                  readonly type: string;
                  readonly id: string;
                };
                readonly reason: string;

                // field: time
                readonly sinceMs: number;
              }[];
              readonly edits?: readonly {
                readonly path: readonly (string | number)[];
                readonly label: string;
                readonly value: unknown;
              }[];
            }
          | {
              readonly kind: 'sent';
              readonly actionID: string;
              readonly outcome:
                | {
                    readonly kind: 'done';
                    readonly sent: unknown;
                    readonly confirmedBy: string | null;
                  }
                | {
                    readonly kind: 'failed';
                    readonly reason: string;
                    readonly tooLate?: true;
                    readonly mayHaveGone?: true;
                  }
                | {
                    readonly kind: 'unknown';
                    readonly attempts: number;
                  }
                | {
                    readonly kind: 'abandoned';
                    readonly by: 'owner' | 'forget' | 'ruling' | 'stop';
                    readonly mayHaveGone?: true;
                  };
              readonly sources?: readonly {
                readonly type: string;
                readonly id: string;
              }[];
              readonly edits?: readonly {
                readonly path: readonly (string | number)[];
                readonly label: string;
                readonly value: unknown;
              }[];
            }
          | {
              readonly kind: 'invalid';
              readonly issues: readonly {
                readonly path: readonly (string | number)[];
                readonly message: string;
                readonly code?: string;
              }[];
            }
          | {
              readonly kind: 'unreachable';
              readonly operation: string;
            }
          | {
              readonly kind: 'revoked';
              readonly cause: {
                readonly type: string;
                readonly id: string;
              };
              readonly edits?: readonly {
                readonly path: readonly (string | number)[];
                readonly label: string;
                readonly value: unknown;
              }[];
            }
          | {
              readonly kind: 'failed';
              readonly actionID: string;
              readonly reason: string;
              readonly edits?: readonly {
                readonly path: readonly (string | number)[];
                readonly label: string;
                readonly value: unknown;
              }[];
            }
          | {
              readonly kind: 'stopped';
              readonly hasBegun: boolean;
            }
          | {
              readonly kind: 'diverged';
              readonly operation: string;
              readonly once: string;
            }
          | null;
        readonly input:
          | {
              readonly kind: 'present';
              readonly value: unknown;
            }
          | {
              readonly kind: 'forgotten' | 'damaged';
            };
      };
      readonly refusal: {
        readonly code: 'unknown-action';
      };
    };

    // Resumes nixie after a pause or a restore, and runs each approval that waited for it. Name one subject to let the approved actions and sends that belong to it or use it go on while the rest stays paused. A hold that a feature set on it, such as a limit, still stands.
    // effects: kernel.resume
    readonly 'kernel.resume': {
      readonly input: {
        // field: subject
        readonly only?: {
          readonly type: string;
          readonly id: string;
        };
      };
      readonly output: null;
      readonly refusal: {
        readonly code: 'unknown-subject';
        readonly subject: {
          readonly type: string;
          readonly id: string;
        };
      };
    };

    // Says what stands in the way of work: what is paused or held, what keeps failing, which features were left out, and which places the rules keep background work from, each with the reason. Use it when {{ owner.name }} asks what is wrong, or why something has not happened. To see what was done, use actions_list. An entry in failing is tried again on its own, unless it has one of these marks. untilRestart means an index that a search uses has stopped, and misses anything newer until nixie restarts. needsRebuild means a list lacks something that can't be read, and is rebuilt at each start. notRetried means it failed once and is not tried again. An entry with send is an action that waits to go out, because the rules could not be checked.
    // effects: kernel.status
    readonly 'kernel.status': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly holds: readonly {
          readonly subject: {
            readonly type: string;
            readonly id: string;
          };
          readonly reason: string;

          // field: time
          readonly sinceMs: number;
        }[];
        readonly failing: readonly {
          readonly worker: string;
          readonly times: number;

          // field: time
          readonly sinceMs: number;

          // field: outside-text
          readonly reason: string;
          readonly send?: {
            // field: id of kernel.action
            readonly actionID: string;
            readonly operation: string;
          };
          readonly untilRestart?: true;
          readonly needsRebuild?: true;
          readonly notRetried?: true;
        }[];
        readonly leftOut: readonly {
          readonly name: string;
          readonly reason: string;
        }[];
        readonly refusedPlaces: readonly {
          readonly work: string;
          readonly origin: string;
          readonly reason: string;

          // field: time
          readonly sinceMs: number;
        }[];
      };
      readonly refusal: never;
    };

    // Connects nixie's mailbox or replaces its token. {{ owner.nameAtSentenceStart }} can approve it on a card. A token pasted in chat stays in that transcript.
    // effects: mail.connect
    readonly 'mail.connect': {
      readonly input: {
        readonly address: string;
        readonly token: string;
      };
      readonly output: {
        // field: id of mail.mailbox
        readonly mailboxID: string;
      };
      readonly refusal: {
        readonly kind: 'other-mailbox';
        readonly address: string;
      };
    };

    // Disconnects the assistant's mailbox, and erases its token. The mail that nixie holds stays, and a mail that waits to go out waits until you connect the same address again.
    // effects: mail.disconnect
    readonly 'mail.disconnect': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: null;
      readonly refusal: {
        readonly kind:
          | 'no-mailbox'
          | 'unknown-mail'
          | 'only-received'
          | 'no-part'
          | 'unreadable'
          | 'no-conversation'
          | 'no-attachment'
          | 'not-kept'
          | 'no-file'
          | 'too-many-bytes'
          | 'no-reply-address';
      };
    };

    // Erases one mail of the assistant's mailbox for good: its people, words and private attachments. Files and messages already saved stay. The mail service keeps its own copy.
    // effects: mail.forget
    readonly 'mail.forget': {
      readonly input: {
        // field: id of mail.mail
        readonly mailID: string;
      };
      readonly output: null;
      readonly refusal: {
        readonly kind:
          | 'no-mailbox'
          | 'unknown-mail'
          | 'only-received'
          | 'no-part'
          | 'unreadable'
          | 'no-conversation'
          | 'no-attachment'
          | 'not-kept'
          | 'no-file'
          | 'too-many-bytes'
          | 'no-reply-address';
      };
    };

    // Lists the mail that arrived in your own mailbox, newest first, each with its ID, thread, sender, subject and time. Use it to find a mail, then open it with mail_read. To hear of mail as it comes, set a wait for mail.arrived with triggers_set. When next is not null, older mail is left.
    // effects: mail.list
    readonly 'mail.list': {
      readonly input: {
        // field: id of mail.mail
        readonly mailID?: string;
        readonly box?: 'received' | 'sent';
        readonly from?: string;
        readonly text?: string;
        readonly isUnread?: true;
        readonly limit?: number;

        // field: id of mail.mail
        readonly before?: string;
      };
      readonly output: {
        readonly mails: readonly {
          // field: id of mail.mail
          readonly mailID: string;

          // field: id of mail.thread
          readonly threadID: string;
          readonly from: string | null;
          readonly to?: readonly string[];
          readonly subject: string | null;

          // field: time
          readonly atMs: number;
          readonly isUnread: boolean;
          readonly state?: 'queued' | 'sent' | 'failed' | 'unsure';
        }[];
        readonly next: string | null;
      };
      readonly refusal: {
        readonly kind:
          | 'no-mailbox'
          | 'unknown-mail'
          | 'only-received'
          | 'no-part'
          | 'unreadable'
          | 'no-conversation'
          | 'no-attachment'
          | 'not-kept'
          | 'no-file'
          | 'too-many-bytes'
          | 'no-reply-address';
      };
    };

    // Returns the address of the assistant's own mailbox, when it was connected and the fingerprint of its token, or null while none is connected.
    // effects: mail.read-mailbox
    readonly 'mail.read-mailbox': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        // field: id of mail.mailbox
        readonly mailboxID: string;
        readonly address: string;

        // field: time
        readonly connectedAtMs: number;
        readonly tokenFingerprint: string | null;
      } | null;
      readonly refusal: never;
    };

    // Connects an outside tool server and says whether nixie will list its tools or needs a sign-in. Use it when you have the server address and either a key or sign-in details. Set replaces to change a connected server and keep its tools.
    // effects: mcp.connect
    readonly 'mcp.connect': {
      readonly input: {
        readonly server: string;
        readonly url: string;
        readonly about?: string;
        readonly within?: string;
        readonly signIn?: {
          readonly clientID: string;
          readonly scopes: readonly string[];
        };
        readonly key?: string;
        readonly replaces?: true;
      };
      readonly output: {
        readonly server: string;
        readonly state: 'listing' | 'needs-sign-in';
      };
      readonly refusal: {
        readonly kind: 'own-machine' | 'name-taken' | 'not-connected';
        readonly server: string;
      };
    };

    // Disconnects a tool server and says whether it was connected. Use it to remove the server and its tools. nixie removes the key or ends the sign-in.
    // effects: mcp.disconnect
    readonly 'mcp.disconnect': {
      readonly input: {
        readonly server: string;
      };
      readonly output: boolean;
      readonly refusal: never;
    };

    // Asks a connected tool server where to sign in to it, and returns that site.
    // effects: mcp.find-sign-in
    readonly 'mcp.find-sign-in': {
      readonly input: {
        readonly server: string;
      };
      readonly output: {
        readonly site: string;
      };
      readonly refusal: {
        readonly kind: 'not-connected' | 'own-machine' | 'no-site' | 'no-address';
        readonly server: string;
      };
    };

    // Lists the outside tool servers that are connected, with each one's tools, whether it needs a sign-in, and what keeps it from working. Use it when a server's tool is missing or fails.
    // effects: mcp.list-servers
    readonly 'mcp.list-servers': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly servers: readonly {
          readonly name: string;
          readonly about: string | null;
          readonly url: string;
          readonly within: string | null;
          readonly access: 'signed-in' | 'needs-sign-in' | 'key';
          readonly signIn: {
            readonly clientID: string;
            readonly scopes: readonly string[];
            readonly isEnded: boolean;
          } | null;
          readonly trouble: {
            readonly reason: string;

            // field: time
            readonly nextTryAtMs: number;
          } | null;
          readonly isUnhealthy: boolean;
          readonly tools:
            | readonly {
                // field: outside-text
                readonly name: string;
                readonly isReadOnly: boolean;
              }[]
            | null;
          readonly leftOut: readonly {
            // field: outside-text
            readonly name: string;
            readonly reason: string;
          }[];
          readonly gone: readonly string[];
        }[];
        readonly returnURL: string | null;
      };
      readonly refusal: never;
    };

    // Begins a sign-in to a connected tool server. Ask {{ owner.name }} to approve the card so the server's sign-in page opens in their browser.
    // effects: mcp.sign-in
    readonly 'mcp.sign-in': {
      readonly input: {
        readonly server: string;
      };
      readonly output: {
        readonly authorizeURL: string;
        readonly expiresAtMs: number;
      };
      readonly refusal: {
        readonly kind: 'not-connected' | 'own-machine' | 'no-site' | 'no-address';
        readonly server: string;
      };
    };

    // Reads the memory a turn brings in: the pinned items, what changed since the thread was told, the index as a transcript opens, and the few items that match the turn's text or bear on what a step changed, leaving out each item the thread already holds.
    // effects: memory.context
    readonly 'memory.context': {
      readonly input: {
        readonly threadID: string;
        readonly opens: boolean;
        readonly text: string;
        readonly given: readonly string[];
        readonly told?: readonly {
          readonly itemID: string;
          readonly version: number;
          readonly isUnread?: true;
        }[];
        readonly toldSeq?: number;
        readonly relatedTo?: string;
      };
      readonly output: {
        readonly pinned: readonly {
          // field: id of memory.item
          readonly itemID: string;
          readonly shortID: string;
          readonly version: number;
          readonly wordsVersion: number;
          readonly state: 'active' | 'retired';
          readonly subject: 'owner' | 'shared' | 'self';
          readonly provenance: 'owner' | 'untrusted';

          // field: outside-text
          readonly text: string;

          // field: outside-text
          readonly gist: string;

          // field: outside-text
          readonly topic: string;
          readonly triggers: readonly string[];
          readonly isPinned: boolean;
          readonly untilMs: number | null;

          // field: time
          readonly createdAtMs: number;

          // field: time
          readonly editedAtMs: number;
          readonly writtenBy: 'owner' | 'assistant';
          readonly threadID: string | null;
          readonly model: string | null;
          readonly isApproved: boolean;
          readonly usage: string;
          readonly sources: readonly {
            // field: subject
            readonly source: {
              readonly type: string;
              readonly id: string;
            };
            readonly isForgotten: boolean;
            readonly words: string | null;
          }[];
          readonly linkedNotes?: {
            readonly notes: readonly {
              // field: subject
              readonly note: {
                readonly type: string;
                readonly id: string;
              };
              readonly title: string | null;
              readonly item: number | null;
              readonly type: string;
            }[];
            readonly total: number;
            readonly disputes: number;
            readonly supersedes: number;
          };
          readonly linkCounts?: {
            readonly disputes: number;
            readonly supersedes: number;
          };
          readonly linkedMoments?: {
            readonly moments: readonly {
              // field: subject
              readonly moment: {
                readonly type: string;
                readonly id: string;
              };
              readonly title: string | null;
            }[];
            readonly total: number;
          };

          // field: outside-text
          readonly quote?: string;
          readonly search?: {
            readonly score?: number;
            readonly similarity?: number;
          };
          readonly history?: readonly (
            | {
                readonly version: number;
                readonly isRemoved: false;

                // field: time
                readonly atMs: number;
                readonly actorID: string;
                readonly text: string | null;
                readonly gist: string | null;
                readonly topic: string | null;
                readonly untilMs: number | null;
                readonly writtenBy: 'owner' | 'assistant' | null;
                readonly threadID: string | null;
                readonly model: string | null;
                readonly sources: readonly {
                  // field: subject
                  readonly source: {
                    readonly type: string;
                    readonly id: string;
                  };
                  readonly isForgotten: boolean;
                  readonly words: string | null;
                }[];

                // field: outside-text
                readonly quote?: string;
                readonly replacedBy: number | null;
              }
            | {
                readonly version: number;
                readonly isRemoved: true;
              }
          )[];
          readonly stateChanges?: readonly {
            readonly kind: 'retired' | 'restored' | 'lapsed';
            readonly version: number;

            // field: time
            readonly atMs: number;
            readonly actorID: string;
          }[];
          readonly historyLeftOut?: number;
        }[];
        readonly unpinned: readonly {
          // field: id of memory.item
          readonly itemID: string;
          readonly shortID: string;
        }[];
        readonly unread: readonly {
          // field: id of memory.item
          readonly itemID: string;
          readonly shortID: string;
          readonly version: number;
        }[];
        readonly core: {
          readonly items: number;
          readonly tokens: number;
          readonly budgetTokens: number;
        };
        readonly index: readonly {
          readonly subject: 'owner' | 'shared' | 'self';
          readonly topic: string;
          readonly count: number;
          readonly isFolded: boolean;
          readonly gists: readonly {
            // field: id of memory.item
            readonly itemID: string;
            readonly shortID: string;
            readonly gist: string;
          }[];
          readonly subTopics?: readonly {
            readonly name: string;
            readonly count: number;

            // field: id of memory.item
            readonly itemID: string;
          }[];
        }[];
        readonly indexLeftOut: {
          readonly topics: number;
          readonly items: number;
        };
        readonly news: readonly {
          // field: id of memory.item
          readonly itemID: string;
          readonly shortID: string;
          readonly change: 'remembered' | 'edited' | 'retired' | 'restored' | 'ended' | 'forgotten';
          readonly wordsVersion: number | null;
          readonly text: string | null;
          readonly untilMs: number | null;
          readonly by: 'owner' | 'assistant' | 'end-time';
          readonly threadID: string | null;
        }[];
        readonly seq: number;
        readonly triggered: readonly {
          // field: id of memory.item
          readonly itemID: string;
          readonly shortID: string;
          readonly version: number;
          readonly wordsVersion: number;
          readonly state: 'active' | 'retired';
          readonly subject: 'owner' | 'shared' | 'self';
          readonly provenance: 'owner' | 'untrusted';

          // field: outside-text
          readonly text: string;

          // field: outside-text
          readonly gist: string;

          // field: outside-text
          readonly topic: string;
          readonly triggers: readonly string[];
          readonly isPinned: boolean;
          readonly untilMs: number | null;

          // field: time
          readonly createdAtMs: number;

          // field: time
          readonly editedAtMs: number;
          readonly writtenBy: 'owner' | 'assistant';
          readonly threadID: string | null;
          readonly model: string | null;
          readonly isApproved: boolean;
          readonly usage: string;
          readonly sources: readonly {
            // field: subject
            readonly source: {
              readonly type: string;
              readonly id: string;
            };
            readonly isForgotten: boolean;
            readonly words: string | null;
          }[];
          readonly linkedNotes?: {
            readonly notes: readonly {
              // field: subject
              readonly note: {
                readonly type: string;
                readonly id: string;
              };
              readonly title: string | null;
              readonly item: number | null;
              readonly type: string;
            }[];
            readonly total: number;
            readonly disputes: number;
            readonly supersedes: number;
          };
          readonly linkCounts?: {
            readonly disputes: number;
            readonly supersedes: number;
          };
          readonly linkedMoments?: {
            readonly moments: readonly {
              // field: subject
              readonly moment: {
                readonly type: string;
                readonly id: string;
              };
              readonly title: string | null;
            }[];
            readonly total: number;
          };

          // field: outside-text
          readonly quote?: string;
          readonly search?: {
            readonly score?: number;
            readonly similarity?: number;
          };
          readonly history?: readonly (
            | {
                readonly version: number;
                readonly isRemoved: false;

                // field: time
                readonly atMs: number;
                readonly actorID: string;
                readonly text: string | null;
                readonly gist: string | null;
                readonly topic: string | null;
                readonly untilMs: number | null;
                readonly writtenBy: 'owner' | 'assistant' | null;
                readonly threadID: string | null;
                readonly model: string | null;
                readonly sources: readonly {
                  // field: subject
                  readonly source: {
                    readonly type: string;
                    readonly id: string;
                  };
                  readonly isForgotten: boolean;
                  readonly words: string | null;
                }[];

                // field: outside-text
                readonly quote?: string;
                readonly replacedBy: number | null;
              }
            | {
                readonly version: number;
                readonly isRemoved: true;
              }
          )[];
          readonly stateChanges?: readonly {
            readonly kind: 'retired' | 'restored' | 'lapsed';
            readonly version: number;

            // field: time
            readonly atMs: number;
            readonly actorID: string;
          }[];
          readonly historyLeftOut?: number;
        }[];
        readonly related: readonly {
          // field: id of memory.item
          readonly itemID: string;
          readonly shortID: string;
          readonly version: number;
          readonly wordsVersion: number;
          readonly state: 'active' | 'retired';
          readonly subject: 'owner' | 'shared' | 'self';
          readonly provenance: 'owner' | 'untrusted';

          // field: outside-text
          readonly text: string;

          // field: outside-text
          readonly gist: string;

          // field: outside-text
          readonly topic: string;
          readonly triggers: readonly string[];
          readonly isPinned: boolean;
          readonly untilMs: number | null;

          // field: time
          readonly createdAtMs: number;

          // field: time
          readonly editedAtMs: number;
          readonly writtenBy: 'owner' | 'assistant';
          readonly threadID: string | null;
          readonly model: string | null;
          readonly isApproved: boolean;
          readonly usage: string;
          readonly sources: readonly {
            // field: subject
            readonly source: {
              readonly type: string;
              readonly id: string;
            };
            readonly isForgotten: boolean;
            readonly words: string | null;
          }[];
          readonly linkedNotes?: {
            readonly notes: readonly {
              // field: subject
              readonly note: {
                readonly type: string;
                readonly id: string;
              };
              readonly title: string | null;
              readonly item: number | null;
              readonly type: string;
            }[];
            readonly total: number;
            readonly disputes: number;
            readonly supersedes: number;
          };
          readonly linkCounts?: {
            readonly disputes: number;
            readonly supersedes: number;
          };
          readonly linkedMoments?: {
            readonly moments: readonly {
              // field: subject
              readonly moment: {
                readonly type: string;
                readonly id: string;
              };
              readonly title: string | null;
            }[];
            readonly total: number;
          };

          // field: outside-text
          readonly quote?: string;
          readonly search?: {
            readonly score?: number;
            readonly similarity?: number;
          };
          readonly history?: readonly (
            | {
                readonly version: number;
                readonly isRemoved: false;

                // field: time
                readonly atMs: number;
                readonly actorID: string;
                readonly text: string | null;
                readonly gist: string | null;
                readonly topic: string | null;
                readonly untilMs: number | null;
                readonly writtenBy: 'owner' | 'assistant' | null;
                readonly threadID: string | null;
                readonly model: string | null;
                readonly sources: readonly {
                  // field: subject
                  readonly source: {
                    readonly type: string;
                    readonly id: string;
                  };
                  readonly isForgotten: boolean;
                  readonly words: string | null;
                }[];

                // field: outside-text
                readonly quote?: string;
                readonly replacedBy: number | null;
              }
            | {
                readonly version: number;
                readonly isRemoved: true;
              }
          )[];
          readonly stateChanges?: readonly {
            readonly kind: 'retired' | 'restored' | 'lapsed';
            readonly version: number;

            // field: time
            readonly atMs: number;
            readonly actorID: string;
          }[];
          readonly historyLeftOut?: number;
        }[];
        readonly searchMode: 'keyword' | 'hybrid';
        readonly fallback?: 'rebuilding' | 'encoder-failed';
      };
      readonly refusal: never;
    };

    // Writes a new version of a memory item and keeps the old one in its history. Use it when a fact changed, was wrong or sits under the wrong subject or topic. A field you leave out stays as it is. To drop a fact that no longer holds in any form, use memory_retire. To split an item that holds 2 facts, edit it down to one and remember the other. To file many items at once, use memory_move_topic.
    // effects: memory.edit, memory.change-owner, memory.change-shared, memory.change-self
    readonly 'memory.edit': {
      readonly input: {
        // field: id of memory.item
        readonly itemID: string;
        readonly version: number;
        readonly text?: string;
        readonly subject?: 'owner' | 'shared' | 'self';
        readonly sourceIDs?: readonly {
          readonly type: string;
          readonly id: string;
        }[];
        readonly until?: number | null;
        readonly gist?: string;
        readonly topic?: string;
        readonly triggers?: readonly string[];
        readonly mergedItemIDs?: readonly string[];
      };
      readonly output: {
        readonly kind: 'written';

        // field: id of memory.item
        readonly itemID: string;
        readonly shortID: string;
        readonly version: number;
        readonly wordsVersion: number;
      };
      readonly refusal: {
        readonly kind:
          | 'not-found'
          | 'stale'
          | 'unknown-source'
          | 'text-too-long'
          | 'invisible-character'
          | 'until-passed'
          | 'pinned-full'
          | 'not-active'
          | 'not-retired'
          | 'unchanged'
          | 'damaged'
          | 'own-notes-not-allowed'
          | 'empty-move'
          | 'same-topic'
          | 'topic-too-long'
          | 'pinned-subject-move'
          | 'stale-items';
        readonly message: string;
        readonly items?: readonly string[];
      };
    };

    // Forgets memory items: erases every version of them and returns their IDs. Other records and conversations stay. It cannot be undone. When any of the items named changed since the page showed it, nothing is forgotten. Supply startedAtMs to forget one item at a time and count those left.
    // effects: memory.forget
    readonly 'memory.forget': {
      readonly input: {
        readonly items?: readonly {
          // field: id of memory.item
          readonly itemID: string;
          readonly version: number;
          readonly state: 'active' | 'retired';
        }[];
        readonly all?: true;
        readonly startedAtMs?: number | null;
      };
      readonly output: {
        readonly kind: 'forgotten';
        readonly itemIDs: readonly string[];
        readonly left?: {
          readonly items: number;

          // field: time
          readonly startedAtMs: number;
        };
      };
      readonly refusal: {
        readonly kind:
          | 'not-found'
          | 'stale'
          | 'unknown-source'
          | 'text-too-long'
          | 'invisible-character'
          | 'until-passed'
          | 'pinned-full'
          | 'not-active'
          | 'not-retired'
          | 'unchanged'
          | 'damaged'
          | 'own-notes-not-allowed'
          | 'empty-move'
          | 'same-topic'
          | 'topic-too-long'
          | 'pinned-subject-move'
          | 'stale-items';
        readonly message: string;
        readonly items?: readonly string[];
      };
    };

    // Lists the memory items in one state, 50 a page, with how full the pinned space is. A forgotten item is its short ID and its times.
    // effects: memory.list
    readonly 'memory.list': {
      readonly input: {
        readonly state: 'active' | 'pinned' | 'retired' | 'forgotten' | 'new' | 'ending';
        readonly includeHistory?: boolean;
        readonly after?: string;
      };
      readonly output: {
        readonly items: readonly (
          | {
              readonly kind: 'item';
              readonly item: {
                // field: id of memory.item
                readonly itemID: string;
                readonly shortID: string;
                readonly version: number;
                readonly wordsVersion: number;
                readonly state: 'active' | 'retired';
                readonly subject: 'owner' | 'shared' | 'self';
                readonly provenance: 'owner' | 'untrusted';

                // field: outside-text
                readonly text: string;

                // field: outside-text
                readonly gist: string;

                // field: outside-text
                readonly topic: string;
                readonly triggers: readonly string[];
                readonly isPinned: boolean;
                readonly untilMs: number | null;

                // field: time
                readonly createdAtMs: number;

                // field: time
                readonly editedAtMs: number;
                readonly writtenBy: 'owner' | 'assistant';
                readonly threadID: string | null;
                readonly model: string | null;
                readonly isApproved: boolean;
                readonly usage: string;
                readonly sources: readonly {
                  // field: subject
                  readonly source: {
                    readonly type: string;
                    readonly id: string;
                  };
                  readonly isForgotten: boolean;
                  readonly words: string | null;
                }[];
                readonly linkedNotes?: {
                  readonly notes: readonly {
                    // field: subject
                    readonly note: {
                      readonly type: string;
                      readonly id: string;
                    };
                    readonly title: string | null;
                    readonly item: number | null;
                    readonly type: string;
                  }[];
                  readonly total: number;
                  readonly disputes: number;
                  readonly supersedes: number;
                };
                readonly linkCounts?: {
                  readonly disputes: number;
                  readonly supersedes: number;
                };
                readonly linkedMoments?: {
                  readonly moments: readonly {
                    // field: subject
                    readonly moment: {
                      readonly type: string;
                      readonly id: string;
                    };
                    readonly title: string | null;
                  }[];
                  readonly total: number;
                };

                // field: outside-text
                readonly quote?: string;
                readonly search?: {
                  readonly score?: number;
                  readonly similarity?: number;
                };
                readonly history?: readonly (
                  | {
                      readonly version: number;
                      readonly isRemoved: false;

                      // field: time
                      readonly atMs: number;
                      readonly actorID: string;
                      readonly text: string | null;
                      readonly gist: string | null;
                      readonly topic: string | null;
                      readonly untilMs: number | null;
                      readonly writtenBy: 'owner' | 'assistant' | null;
                      readonly threadID: string | null;
                      readonly model: string | null;
                      readonly sources: readonly {
                        // field: subject
                        readonly source: {
                          readonly type: string;
                          readonly id: string;
                        };
                        readonly isForgotten: boolean;
                        readonly words: string | null;
                      }[];

                      // field: outside-text
                      readonly quote?: string;
                      readonly replacedBy: number | null;
                    }
                  | {
                      readonly version: number;
                      readonly isRemoved: true;
                    }
                )[];
                readonly stateChanges?: readonly {
                  readonly kind: 'retired' | 'restored' | 'lapsed';
                  readonly version: number;

                  // field: time
                  readonly atMs: number;
                  readonly actorID: string;
                }[];
                readonly historyLeftOut?: number;
              };
            }
          | {
              readonly kind: 'damaged';

              // field: id of memory.item
              readonly itemID: string;
              readonly shortID: string;

              // field: time
              readonly createdAtMs: number;

              // field: time
              readonly changedAtMs: number;
              readonly version: number;
              readonly state: 'active' | 'retired';
            }
          | {
              readonly kind: 'forgotten';

              // field: id of memory.item
              readonly itemID: string;
              readonly shortID: string;

              // field: time
              readonly createdAtMs: number;

              // field: time
              readonly changedAtMs: number;
            }
        )[];
        readonly total: number;
        readonly after: string | null;
        readonly core: {
          readonly items: number;
          readonly tokens: number;
          readonly budgetTokens: number;
        };
      };
      readonly refusal: never;
    };

    // Lists memory items that have not come up for a while, those that never came up first, each with its gist, topic and how often it came up. Use it when you tidy your memory, to find items to retire or to merge. since says when the counts start, so an item older than that may have come up before. An unused item can still be true, so read it with memory_recall before you retire it.
    // effects: memory.list-unused
    readonly 'memory.list-unused': {
      readonly input: {
        readonly days: number;
        readonly after?: string;
      };
      readonly output: {
        readonly items: readonly {
          // field: id of memory.item
          readonly itemID: string;
          readonly shortID: string;

          // field: outside-text
          readonly gist: string;

          // field: outside-text
          readonly topic: string;
          readonly subject: 'owner' | 'shared' | 'self';
          readonly version: number;
          readonly usage: string;
        }[];
        readonly total: number;
        readonly sinceMs: number | null;
        readonly after: string | null;
      };
      readonly refusal: never;
    };

    // Files many memory items under another topic at once, and returns how many moved. Use it to rename a topic, to join two topics, or to gather items that belong together. To change one item, use memory_edit. A pinned item keeps its subject.
    // effects: memory.move-topic, memory.change-owner, memory.change-shared, memory.change-self
    readonly 'memory.move-topic': {
      readonly input: {
        readonly from?: {
          readonly topic: string;
          readonly subject: 'owner' | 'shared' | 'self';
        };
        readonly items?: readonly string[];
        readonly to: {
          readonly topic: string;
          readonly subject: 'owner' | 'shared' | 'self';
        };
      };
      readonly output: {
        readonly kind: 'moved';
        readonly active: number;
        readonly retired: number;
      };
      readonly refusal: {
        readonly kind:
          | 'not-found'
          | 'stale'
          | 'unknown-source'
          | 'text-too-long'
          | 'invisible-character'
          | 'until-passed'
          | 'pinned-full'
          | 'not-active'
          | 'not-retired'
          | 'unchanged'
          | 'damaged'
          | 'own-notes-not-allowed'
          | 'empty-move'
          | 'same-topic'
          | 'topic-too-long'
          | 'pinned-subject-move'
          | 'stale-items';
        readonly message: string;
        readonly items?: readonly string[];
      };
    };

    // Lists the changes to memory that an actor other than {{ owner.name }} made, newest first, each with the item's text at that version, its sources, the thread it came from, and whether undo would still reverse it.
    // effects: memory.notices
    readonly 'memory.notices': {
      readonly input: {
        readonly threadID?: string;
        readonly limit?: number;
      };
      readonly output: {
        readonly kind: 'notices';
        readonly notices: readonly (
          | {
              readonly noticeID: string;
              readonly seq: number;

              // field: time
              readonly atMs: number;
              readonly actorID: string;
              readonly threadID: string | null;

              // field: id of memory.item
              readonly itemID: string;
              readonly shortID: string;
              readonly change:
                | 'remembered'
                | 'edited'
                | 'retired'
                | 'restored'
                | 'pinned'
                | 'unpinned';
              readonly version: number;
              readonly text: string | null;
              readonly untilMs: number | null;
              readonly sources: readonly {
                // field: subject
                readonly source: {
                  readonly type: string;
                  readonly id: string;
                };
                readonly isForgotten: boolean;
                readonly words: string | null;
              }[];
              readonly state: 'active' | 'retired';
              readonly undo: 'available' | 'undone' | 'changed-since';
            }
          | {
              readonly noticeID: string;
              readonly seq: number;

              // field: time
              readonly atMs: number;
              readonly actorID: string;
              readonly threadID: string | null;
              readonly change: 'moved';
              readonly items: number;
              readonly topics: {
                readonly from: string | null;
                readonly to: string;
              } | null;
            }
        )[];
      };
      readonly refusal: never;
    };

    // Pins a memory item so it is in front of you on every turn, or unpins it. Use it for a fact you need in nearly every conversation, such as {{ owner.name }}'s name. An unpinned item stays in memory, and memory_recall still finds it. Pinned items share a limited space, so a pin is refused when there is no room; unpin another item first. A retired item can't be pinned.
    // effects: memory.pin, memory.change-owner, memory.change-shared, memory.change-self
    readonly 'memory.pin': {
      readonly input: {
        // field: id of memory.item
        readonly itemID: string;
        readonly version: number;
        readonly isPinned: boolean;
      };
      readonly output: {
        readonly kind: 'written';

        // field: id of memory.item
        readonly itemID: string;
        readonly shortID: string;
        readonly version: number;
        readonly wordsVersion: number;
      };
      readonly refusal: {
        readonly kind:
          | 'not-found'
          | 'stale'
          | 'unknown-source'
          | 'text-too-long'
          | 'invisible-character'
          | 'until-passed'
          | 'pinned-full'
          | 'not-active'
          | 'not-retired'
          | 'unchanged'
          | 'damaged'
          | 'own-notes-not-allowed'
          | 'empty-move'
          | 'same-topic'
          | 'topic-too-long'
          | 'pinned-subject-move'
          | 'stale-items';
        readonly message: string;
        readonly items?: readonly string[];
      };
    };

    // Reads the text of memory items at the versions given.
    // effects: memory.read-versions
    readonly 'memory.read-versions': {
      readonly input: {
        readonly versions: readonly {
          readonly itemID: string;
          readonly version: number;
        }[];
        readonly threadID: string;
        readonly untilMs: number;
      };
      readonly output: {
        readonly versions: readonly {
          // field: id of memory.item
          readonly itemID: string;
          readonly shortID: string;
          readonly version: number;
          readonly text: string | null;
          readonly score: number | null;
        }[];
      };
      readonly refusal: never;
    };

    // Recalls what you know about a topic, your self-notes included, and returns each item with its text, version, sources and whether it is pinned. Let it inform your answer and how you act. Use it when you half-remember something {{ owner.name }} said, when a detail from before would change your answer, and before you edit, retire or pin an item. Answer from an item's own words, because a gist or an earlier summary leaves details out.
    // effects: memory.recall
    readonly 'memory.recall': {
      readonly input: {
        readonly query?: string;
        readonly itemIDs?: readonly string[];
        readonly topic?: string;
        readonly topics?: true;
        readonly subjects?: readonly ('owner' | 'shared' | 'self')[];
        readonly includeRetired?: boolean;
        readonly includeHistory?: boolean;
        readonly limit?: number;
        readonly after?: string;
      };
      readonly output:
        | {
            readonly kind: 'recalled';
            readonly items: readonly {
              // field: id of memory.item
              readonly itemID: string;
              readonly shortID: string;
              readonly version: number;
              readonly wordsVersion: number;
              readonly state: 'active' | 'retired';
              readonly subject: 'owner' | 'shared' | 'self';
              readonly provenance: 'owner' | 'untrusted';

              // field: outside-text
              readonly text: string;

              // field: outside-text
              readonly gist: string;

              // field: outside-text
              readonly topic: string;
              readonly triggers: readonly string[];
              readonly isPinned: boolean;
              readonly untilMs: number | null;

              // field: time
              readonly createdAtMs: number;

              // field: time
              readonly editedAtMs: number;
              readonly writtenBy: 'owner' | 'assistant';
              readonly threadID: string | null;
              readonly model: string | null;
              readonly isApproved: boolean;
              readonly usage: string;
              readonly sources: readonly {
                // field: subject
                readonly source: {
                  readonly type: string;
                  readonly id: string;
                };
                readonly isForgotten: boolean;
                readonly words: string | null;
              }[];
              readonly linkedNotes?: {
                readonly notes: readonly {
                  // field: subject
                  readonly note: {
                    readonly type: string;
                    readonly id: string;
                  };
                  readonly title: string | null;
                  readonly item: number | null;
                  readonly type: string;
                }[];
                readonly total: number;
                readonly disputes: number;
                readonly supersedes: number;
              };
              readonly linkCounts?: {
                readonly disputes: number;
                readonly supersedes: number;
              };
              readonly linkedMoments?: {
                readonly moments: readonly {
                  // field: subject
                  readonly moment: {
                    readonly type: string;
                    readonly id: string;
                  };
                  readonly title: string | null;
                }[];
                readonly total: number;
              };

              // field: outside-text
              readonly quote?: string;
              readonly search?: {
                readonly score?: number;
                readonly similarity?: number;
              };
              readonly history?: readonly (
                | {
                    readonly version: number;
                    readonly isRemoved: false;

                    // field: time
                    readonly atMs: number;
                    readonly actorID: string;
                    readonly text: string | null;
                    readonly gist: string | null;
                    readonly topic: string | null;
                    readonly untilMs: number | null;
                    readonly writtenBy: 'owner' | 'assistant' | null;
                    readonly threadID: string | null;
                    readonly model: string | null;
                    readonly sources: readonly {
                      // field: subject
                      readonly source: {
                        readonly type: string;
                        readonly id: string;
                      };
                      readonly isForgotten: boolean;
                      readonly words: string | null;
                    }[];

                    // field: outside-text
                    readonly quote?: string;
                    readonly replacedBy: number | null;
                  }
                | {
                    readonly version: number;
                    readonly isRemoved: true;
                  }
              )[];
              readonly stateChanges?: readonly {
                readonly kind: 'retired' | 'restored' | 'lapsed';
                readonly version: number;

                // field: time
                readonly atMs: number;
                readonly actorID: string;
              }[];
              readonly historyLeftOut?: number;
            }[];
            readonly missing: readonly string[];
            readonly leftOut?: readonly string[];
            readonly searchMode?: 'keyword' | 'hybrid';
            readonly fallback?: 'rebuilding' | 'encoder-failed';
            readonly after: string | null;
          }
        | {
            readonly kind: 'topic';
            readonly lines: readonly {
              // field: id of memory.item
              readonly itemID: string;
              readonly shortID: string;

              // field: outside-text
              readonly gist: string;

              // field: outside-text
              readonly topic: string;
              readonly subject: 'owner' | 'shared' | 'self';
              readonly isPinned: boolean;
              readonly version: number;
            }[];
            readonly total: number;
            readonly after: string | null;
          }
        | {
            readonly kind: 'topics';
            readonly topics: readonly {
              // field: outside-text
              readonly topic: string;
              readonly subject: 'owner' | 'shared' | 'self';
              readonly count: number;
            }[];
            readonly total: number;
            readonly after: string | null;
          };
      readonly refusal: never;
    };

    // Remembers one new fact, so it informs what you say and do later, and returns the item's ID and version. Use it when {{ owner.name }} tells you something worth keeping, or when you learn something about yourself. To change what you already remember, use memory_edit, so check memory_recall first when you may know it already.
    // effects: memory.remember, memory.change-owner, memory.change-shared, memory.change-self
    readonly 'memory.remember': {
      readonly input: {
        readonly text: string;
        readonly subject: 'owner' | 'shared' | 'self';
        readonly sourceIDs: readonly {
          readonly type: string;
          readonly id: string;
        }[];
        readonly until?: number | null;
        readonly gist: string;
        readonly topic: string;
        readonly triggers?: readonly string[];
        readonly isPinned?: boolean;
      };
      readonly output: {
        readonly kind: 'written';

        // field: id of memory.item
        readonly itemID: string;
        readonly shortID: string;
        readonly version: number;
        readonly wordsVersion: number;
      };
      readonly refusal: {
        readonly kind:
          | 'not-found'
          | 'stale'
          | 'unknown-source'
          | 'text-too-long'
          | 'invisible-character'
          | 'until-passed'
          | 'pinned-full'
          | 'not-active'
          | 'not-retired'
          | 'unchanged'
          | 'damaged'
          | 'own-notes-not-allowed'
          | 'empty-move'
          | 'same-topic'
          | 'topic-too-long'
          | 'pinned-subject-move'
          | 'stale-items';
        readonly message: string;
        readonly items?: readonly string[];
      };
    };

    // Brings a retired memory item back into use, and returns its version. Use it when a retired fact holds again. An until that has passed is dropped, so set a new one with memory_edit when the fact ends again. It refuses a pinned item that no longer fits beside the other pinned ones.
    // effects: memory.restore, memory.change-owner, memory.change-shared, memory.change-self
    readonly 'memory.restore': {
      readonly input: {
        // field: id of memory.item
        readonly itemID: string;
        readonly version: number;
      };
      readonly output: {
        readonly kind: 'written';

        // field: id of memory.item
        readonly itemID: string;
        readonly shortID: string;
        readonly version: number;
        readonly wordsVersion: number;
      };
      readonly refusal: {
        readonly kind:
          | 'not-found'
          | 'stale'
          | 'unknown-source'
          | 'text-too-long'
          | 'invisible-character'
          | 'until-passed'
          | 'pinned-full'
          | 'not-active'
          | 'not-retired'
          | 'unchanged'
          | 'damaged'
          | 'own-notes-not-allowed'
          | 'empty-move'
          | 'same-topic'
          | 'topic-too-long'
          | 'pinned-subject-move'
          | 'stale-items';
        readonly message: string;
        readonly items?: readonly string[];
      };
    };

    // Retires a memory item that stopped being true, such as an old address, so it no longer comes to mind or shows in a search. The item keeps its history, and memory_restore brings it back. When the fact still holds in a new form, use memory_edit.
    // effects: memory.retire, memory.change-owner, memory.change-shared, memory.change-self
    readonly 'memory.retire': {
      readonly input: {
        // field: id of memory.item
        readonly itemID: string;
        readonly version: number;
      };
      readonly output: {
        readonly kind: 'written';

        // field: id of memory.item
        readonly itemID: string;
        readonly shortID: string;
        readonly version: number;
        readonly wordsVersion: number;
      };
      readonly refusal: {
        readonly kind:
          | 'not-found'
          | 'stale'
          | 'unknown-source'
          | 'text-too-long'
          | 'invisible-character'
          | 'until-passed'
          | 'pinned-full'
          | 'not-active'
          | 'not-retired'
          | 'unchanged'
          | 'damaged'
          | 'own-notes-not-allowed'
          | 'empty-move'
          | 'same-topic'
          | 'topic-too-long'
          | 'pinned-subject-move'
          | 'stale-items';
        readonly message: string;
        readonly items?: readonly string[];
      };
    };

    // Reverses the change a memory notice names, and returns the item's version after it. It refuses a notice whose item changed after it, and a notice of a move.
    // effects: memory.undo, memory.change-owner, memory.change-shared, memory.change-self
    readonly 'memory.undo': {
      readonly input: {
        readonly notice: string;
      };
      readonly output: {
        readonly kind: 'written';

        // field: id of memory.item
        readonly itemID: string;
        readonly shortID: string;
        readonly version: number;
        readonly wordsVersion: number;
      };
      readonly refusal: {
        readonly kind:
          | 'not-found'
          | 'stale'
          | 'unknown-source'
          | 'text-too-long'
          | 'invisible-character'
          | 'until-passed'
          | 'pinned-full'
          | 'not-active'
          | 'not-retired'
          | 'unchanged'
          | 'damaged'
          | 'own-notes-not-allowed'
          | 'empty-move'
          | 'same-topic'
          | 'topic-too-long'
          | 'pinned-subject-move'
          | 'stale-items';
        readonly message: string;
        readonly items?: readonly string[];
      };
    };

    // Chooses the default conversation model, the model for small requests, and the models agents can choose. Use it to change model settings for this nixie. Fields you leave out stay as they are.
    // effects: models.choose
    readonly 'models.choose': {
      readonly input: {
        readonly conversation?: {
          readonly provider: string;
          readonly model: string;
          readonly effort?: string;
          readonly cacheFor?: 'minutes' | 'hour';
          readonly upstream?: string;
        };
        readonly task?: {
          readonly provider: string;
          readonly model: string;
          readonly effort?: string;
          readonly cacheFor?: 'minutes' | 'hour';
          readonly upstream?: string;
        } | null;
        readonly small?: {
          readonly provider: string;
          readonly model: string;
          readonly effort?: string;
          readonly cacheFor?: 'minutes' | 'hour';
          readonly upstream?: string;
        } | null;
        readonly taskModels?: Readonly<
          Record<
            string,
            {
              readonly choice: {
                readonly provider: string;
                readonly model: string;
                readonly effort?: string;
                readonly cacheFor?: 'minutes' | 'hour';
                readonly upstream?: string;
              };
              readonly about: string;
            } | null
          >
        >;
        readonly agentModels?: Readonly<
          Record<
            string,
            {
              readonly choice: {
                readonly provider: string;
                readonly model: string;
                readonly effort?: string;
                readonly cacheFor?: 'minutes' | 'hour';
                readonly upstream?: string;
              };
              readonly about: string;
            } | null
          >
        >;
        readonly contextWindows?: {
          readonly conversation?: number | null;
          readonly task?: number | null;
        };
      };
      readonly output: null;
      readonly refusal:
        | {
            readonly kind: 'no-provider';
            readonly provider: string;
          }
        | {
            readonly kind: 'no-model';
            readonly name: string;
            readonly model: string;
          }
        | {
            readonly kind: 'no-effort';
            readonly model: string;
            readonly effort: string;
            readonly efforts: readonly string[];
          }
        | {
            readonly kind: 'no-upstream';
            readonly model: string;
          };
    };

    // Connects a model provider with a pasted key or starts a plan sign-in. The current connection works until the new one takes its place. {{ owner.nameAtSentenceStart }} can approve it on a card. A key pasted in chat stays in that transcript.
    // effects: models.connect
    readonly 'models.connect': {
      readonly input: {
        readonly provider: string;
        readonly key?: string;
        readonly lastDay?: string;
      };
      readonly output: null;
      readonly refusal:
        | {
            readonly kind: 'no-provider';
            readonly provider: string;
          }
        | {
            readonly kind: 'takes-no-key';
            readonly name: string;
          }
        | {
            readonly kind: 'needs-key';
            readonly name: string;
            readonly asks: string;
          };
    };

    // Reads whether the key of the model that the conversation runs on ends soon.
    // effects: models.context
    readonly 'models.context': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly warning: string | null;
      };
      readonly refusal: never;
    };

    // Disconnects a model provider. What runs on it waits until you connect it again or choose another model.
    // effects: models.disconnect
    readonly 'models.disconnect': {
      readonly input: {
        readonly provider: string;
      };
      readonly output: boolean;
      readonly refusal: never;
    };

    // Shows the model input behind a reply, with how the request ended. Use it to see what the model had when it answered. The result says whether nixie saved the input, reconstructed it, or could not recover it.
    // effects: models.read-copy
    readonly 'models.inspect-reply': {
      readonly input: {
        // field: id of conversation.message
        readonly messageID: string;
      };
      readonly output: {
        readonly source: 'copy' | 'reconstructed' | 'unavailable';
        readonly turnID: string;
        readonly requestID: string;
        readonly agent: string;
        readonly requests: readonly {
          readonly requestID: string;
          readonly turnID: string;

          // field: time
          readonly startedAtMs: number;
          readonly purpose: 'turn' | 'compaction';
          readonly outcome: 'answered' | 'failed' | 'interrupted' | 'unfinished';
          readonly provider: string;
          readonly model: string;
          readonly replyID: string | null;
        }[];
        readonly body: string | null;
        readonly gaps: readonly string[];
        readonly laterPeerMessages?: {
          readonly threadID: string;
          readonly messageIDs: readonly string[];
        };
      };
      readonly refusal: {
        readonly kind: 'unavailable';
      };
    };

    // Shows what a model was sent for one request, with how it ended. Use it to see an earlier request in a turn or one that has no reply. For a reply by its message ID, use models_inspect_reply.
    // effects: models.read-copy
    readonly 'models.inspect-request': {
      readonly input: {
        readonly turnID: string;
        readonly requestID: string;
      };
      readonly output: {
        readonly source: 'copy' | 'reconstructed' | 'unavailable';
        readonly turnID: string;
        readonly requestID: string;
        readonly agent: string;
        readonly requests: readonly {
          readonly requestID: string;
          readonly turnID: string;

          // field: time
          readonly startedAtMs: number;
          readonly purpose: 'turn' | 'compaction';
          readonly outcome: 'answered' | 'failed' | 'interrupted' | 'unfinished';
          readonly provider: string;
          readonly model: string;
          readonly replyID: string | null;
        }[];
        readonly body: string | null;
        readonly gaps: readonly string[];
        readonly laterPeerMessages?: {
          readonly threadID: string;
          readonly messageIDs: readonly string[];
        };
      };
      readonly refusal: {
        readonly kind: 'unavailable';
      };
    };

    // Keeps a copy of each request that nixie sends to a model, or stops.
    // effects: models.keep-copies
    readonly 'models.keep-copies': {
      readonly input: {
        readonly forHours: number | 'always' | null;
        readonly drop?: boolean;
      };
      readonly output: {
        readonly isOn: boolean;
        readonly untilMs: number | null;
      };
      readonly refusal: {
        readonly kind: 'not-offered';
      };
    };

    // Lists the models you can choose by name and what each is for. Use it to pick a model when you open a thread or change your model in a thread. If the list is empty, use the usual model.
    // effects: models.list
    readonly 'models.list': {
      readonly input: {
        readonly agentID?: string;
      };
      readonly output: {
        readonly models: readonly {
          readonly name: string;
          readonly about: string;
        }[];
      };
      readonly refusal: {
        readonly kind: 'agent-unavailable';
      };
    };

    // Reads the model providers, how each stands, the models it offers, and what everything runs on.
    // effects: models.read
    readonly 'models.read': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly providers: readonly {
          readonly id: string;
          readonly name: string;
          readonly state: 'connected' | 'not-connected' | 'ended' | 'key-refused';
          readonly connect: 'paste' | 'code' | 'none';
          readonly account: string | null;
          readonly signIn: {
            readonly state: 'waiting' | 'failed';
            readonly endsAtMs: number | null;
            readonly reason: string | null;
          } | null;
          readonly isPlainHTTP: boolean;
          readonly fingerprint: string | null;
          readonly lastDay: string | null;
          readonly asks: string | null;
          readonly pricesFrom: string | null;
          readonly models: readonly {
            readonly id: string;
            readonly name: string;
            readonly contextWindow: number;
            readonly efforts: readonly string[];
            readonly prices: {
              readonly input: number;
              readonly output: number;
              readonly cachedInput?: number;
              readonly cacheWrite?: number;
              readonly cacheWrite1h?: number;
              readonly longPrompt?: {
                readonly input: number;
                readonly output: number;
                readonly cachedInput?: number;
                readonly cacheWrite?: number;
                readonly cacheWrite1h?: number;
                readonly overTokens: number;
              };
            } | null;
            readonly canPinUpstream: boolean;
            readonly pictures?: {
              readonly count: number;
              readonly bytes: number;
            } | null;
            readonly canLoadTools: boolean;
            readonly isYours: boolean;
          }[];
        }[];
        readonly conversation: {
          readonly choice: {
            readonly provider: string;
            readonly model: string;
            readonly effort: string;
            readonly cacheFor?: 'minutes' | 'hour';
            readonly upstream?: string;
          } | null;
          readonly waiting: string | null;
        };
        readonly task: {
          readonly choice: {
            readonly provider: string;
            readonly model: string;
            readonly effort: string;
            readonly cacheFor?: 'minutes' | 'hour';
            readonly upstream?: string;
          } | null;
          readonly waiting: string | null;
        };
        readonly small: {
          readonly choice: {
            readonly provider: string;
            readonly model: string;
            readonly effort: string;
            readonly cacheFor?: 'minutes' | 'hour';
            readonly upstream?: string;
          } | null;
          readonly waiting: string | null;
        } | null;
        readonly taskModels: Readonly<
          Record<
            string,
            {
              readonly choice: {
                readonly provider: string;
                readonly model: string;
                readonly effort: string;
                readonly cacheFor?: 'minutes' | 'hour';
                readonly upstream?: string;
              };
              readonly about: string;
              readonly waiting: string | null;
            }
          >
        >;
        readonly agentModels: Readonly<
          Record<
            string,
            {
              readonly choice: {
                readonly provider: string;
                readonly model: string;
                readonly effort: string;
                readonly cacheFor?: 'minutes' | 'hour';
                readonly upstream?: string;
              };
              readonly about: string;
              readonly waiting: string | null;
            }
          >
        >;
        readonly contextWindows: {
          readonly conversation: number | null;
          readonly task: number | null;
        };
        readonly copies: {
          readonly isOn: boolean;
          readonly untilMs: number | null;
        } | null;
        readonly issues: readonly string[];
      };
      readonly refusal: never;
    };

    // Lists the newest 200 copies of a thread's model requests, newest first.
    // effects: models.read-copies
    readonly 'models.read-copies': {
      readonly input: {
        readonly threadID: string;

        // field: time
        readonly untilMs?: number;
      };
      readonly output: readonly {
        readonly requestID: string;

        // field: time
        readonly atMs: number;
        readonly bytes: number;
      }[];
      readonly refusal: never;
    };

    // Opens a kept model request as a JSON file and returns its file ID and size. Use it to inspect what nixie sent to a model. Use models_read_copies to find the request ID.
    // effects: models.read-copy
    readonly 'models.read-copy': {
      readonly input: {
        readonly requestID: string;
      };
      readonly output: {
        readonly bytes: number;

        // field: file
        readonly fileID?: string;
      };
      readonly refusal: {
        readonly kind: 'no-copy' | 'damaged';
      };
    };

    // Shows the page and short-lived pairing code for a model provider sign-in. Give both to {{ owner.name }} so they can finish the sign-in.
    // effects: models.read-sign-in
    readonly 'models.read-sign-in': {
      readonly input: {
        readonly provider: string;
      };
      readonly output: {
        readonly address: string;
        readonly code: string;
        readonly endsAtMs: number;
      } | null;
      readonly refusal: never;
    };

    // Adds a model that a provider's list lacks. With null it takes one that you added away.
    // effects: models.set-model
    readonly 'models.set-model': {
      readonly input: {
        readonly provider: string;
        readonly id: string;
        readonly model: {
          readonly contextWindow: number;
          readonly efforts: readonly ('low' | 'medium' | 'high' | 'xhigh' | 'max')[];
          readonly prices?: {
            readonly input: number;
            readonly output: number;
            readonly cachedInput?: number;
            readonly cacheWrite?: number;
            readonly cacheWrite1h?: number;
            readonly longPrompt?: {
              readonly input: number;
              readonly output: number;
              readonly cachedInput?: number;
              readonly cacheWrite?: number;
              readonly cacheWrite1h?: number;
              readonly overTokens: number;
            };
          };
          readonly pictures?: {
            readonly count: number;
            readonly bytes: number;
          } | null;
          readonly canLoadTools?: boolean;
        } | null;
      };
      readonly output: null;
      readonly refusal:
        | {
            readonly kind: 'no-provider';
            readonly provider: string;
          }
        | {
            readonly kind: 'is-listed';
            readonly name: string;
            readonly model: string;
          }
        | {
            readonly kind: 'in-use';
            readonly model: string;
          };
    };

    // Changes the title of a moment, or where its stretch starts and ends, and returns its new version. Use it to fix either after you kept it. Only the thread that a moment is from can move its ends. To write your reading of a moment, use moments_reflect.
    // effects: moments.edit
    readonly 'moments.edit': {
      readonly input: {
        // field: id of moments.moment
        readonly momentID: string;
        readonly version: number;
        readonly title?: string;

        // field: subject
        readonly first?: {
          readonly type: string;
          readonly id: string;
        };

        // field: subject
        readonly last?: {
          readonly type: string;
          readonly id: string;
        };
      };
      readonly output: {
        readonly version: number;
      };
      readonly refusal:
        | {
            readonly kind:
              | 'not-found'
              | 'damaged'
              | 'unchanged'
              | 'not-on-your-thread'
              | 'wrong-order'
              | 'no-such-reflection'
              | 'no-model'
              | 'no-such-item'
              | 'already-linked'
              | 'not-linked'
              | 'already-retired'
              | 'not-retired';
          }
        | {
            readonly kind: 'stale';
            readonly version: number;
          };
    };

    // Finds kept moments, and returns each with its ID, title, state, version and when it was kept. Use it to find the conversation where a rule was set or a case was decided, then read it with moments_read. A search looks through titles, notes and reflections. While isMeaningReady is false it went by words alone, so try other words before you take a moment as missing.
    // effects: moments.find
    readonly 'moments.find': {
      readonly input: {
        readonly query?: string;

        // field: time
        readonly from?: number;

        // field: time
        readonly to?: number;

        // field: id of threads.thread
        readonly threadID?: string;
        readonly includeRetired?: boolean;
        readonly after?: string;
        readonly limit?: number;
      };
      readonly output: {
        readonly moments: readonly {
          // field: id of moments.moment
          readonly momentID: string;
          readonly title: string | null;
          readonly version: number;
          readonly state: 'active' | 'retired';

          // field: time
          readonly keptAtMs: number;

          // field: id of threads.thread
          readonly threadID: string;
          readonly taskName: string | null;
          readonly editedAtMs: number | null;
          readonly reflectionCount: number;
        }[];
        readonly next: string | null;
        readonly isMeaningReady: boolean;
      };
      readonly refusal: never;
    };

    // Finds the items that a moment can link to, best match first.
    // effects: moments.find-items
    readonly 'moments.find-items': {
      readonly input: {
        readonly query: string;
      };
      readonly output: {
        readonly items: readonly {
          // field: subject
          readonly subject: {
            readonly type: string;
            readonly id: string;
          };
          readonly words: string;
        }[];
      };
      readonly refusal: never;
    };

    // Forgets a moment: erases its title, note, reflections and copied tool results. The conversation it is from stays.
    // effects: moments.forget
    readonly 'moments.forget': {
      readonly input: {
        // field: id of moments.moment
        readonly momentID: string;
        readonly version: number;
      };
      readonly output: Readonly<Record<string, never>>;
      readonly refusal:
        | {
            readonly kind:
              | 'not-found'
              | 'damaged'
              | 'unchanged'
              | 'not-on-your-thread'
              | 'wrong-order'
              | 'no-such-reflection'
              | 'no-model'
              | 'no-such-item'
              | 'already-linked'
              | 'not-linked'
              | 'already-retired'
              | 'not-retired';
          }
        | {
            readonly kind: 'stale';
            readonly version: number;
          };
    };

    // Links an item of your memory to the moment that explains it, as a "because" from the fact to the conversation. Use it when a fact was set in a moment you kept. To take a link away, use moments_unlink.
    // effects: moments.link
    readonly 'moments.link': {
      readonly input: {
        // field: id of moments.moment
        readonly momentID: string;

        // field: subject
        readonly itemID: {
          readonly type: string;
          readonly id: string;
        };
      };
      readonly output: Readonly<Record<string, never>>;
      readonly refusal:
        | {
            readonly kind:
              | 'not-found'
              | 'damaged'
              | 'unchanged'
              | 'not-on-your-thread'
              | 'wrong-order'
              | 'no-such-reflection'
              | 'no-model'
              | 'no-such-item'
              | 'already-linked'
              | 'not-linked'
              | 'already-retired'
              | 'not-retired';
          }
        | {
            readonly kind: 'stale';
            readonly version: number;
          };
    };

    // Writes {{ owner.name }}'s own note on a moment, in place of the one before.
    // effects: moments.note
    readonly 'moments.note': {
      readonly input: {
        // field: id of moments.moment
        readonly momentID: string;
        readonly version: number;
        readonly text: string;
      };
      readonly output: {
        readonly version: number;
      };
      readonly refusal:
        | {
            readonly kind:
              | 'not-found'
              | 'damaged'
              | 'unchanged'
              | 'not-on-your-thread'
              | 'wrong-order'
              | 'no-such-reflection'
              | 'no-model'
              | 'no-such-item'
              | 'already-linked'
              | 'not-linked'
              | 'already-retired'
              | 'not-retired';
          }
        | {
            readonly kind: 'stale';
            readonly version: number;
          };
    };

    // Reads a kept moment in its own words: its title, {{ owner.name }}'s note, each reflection with the model that wrote it, and its past messages in order. Use it when the reason behind a fact matters, such as for a case that the fact doesn't cover. A long moment comes a page at a time: the note first, then the reflections, then the messages, so read on while next holds a value. A message with a null text was forgotten.
    // effects: moments.read
    readonly 'moments.read': {
      readonly input: {
        // field: id of moments.moment
        readonly momentID: string;
        readonly include?: 'conversation' | 'all';
        readonly after?: string;
      };
      readonly output: {
        // field: id of moments.moment
        readonly momentID: string;
        readonly title: string;
        readonly isTitleYours: boolean;
        readonly version: number;
        readonly state: 'active' | 'retired';

        // field: id of threads.thread
        readonly threadID: string;

        // field: time
        readonly keptAtMs: number;
        readonly editedAtMs: number | null;
        readonly first: {
          readonly subject: {
            readonly type: string;
            readonly id: string;
          } | null;
          readonly atMs: number | null;
        };
        readonly last: {
          readonly subject: {
            readonly type: string;
            readonly id: string;
          } | null;
          readonly atMs: number | null;
        };
        readonly recordCount: number;
        readonly note: {
          // field: owner-text
          readonly text: string;

          // field: time
          readonly atMs: number;
        } | null;
        readonly reflections: readonly {
          readonly reflectionID: string;
          readonly model: string;

          // field: outside-text
          readonly text: string;

          // field: time
          readonly atMs: number;
        }[];
        readonly items: readonly {
          // field: subject
          readonly subject: {
            readonly type: string;
            readonly id: string;
          };
          readonly shortID: string | null;
          readonly words: string | null;
        }[];
        readonly entries: readonly (
          | {
              // field: id of threads.message
              readonly messageID: string;
              readonly who: 'user' | 'assistant';

              // field: time
              readonly atMs: number;
              readonly text: string | null;
              readonly pasted?: readonly {
                readonly start: number;
                readonly end: number;
                readonly source: 'pasted' | 'dropped';
              }[];
              readonly fileIDs?: readonly string[];
              readonly isCut: boolean;
            }
          | {
              // field: id of threads.message
              readonly messageID: string;
              readonly who: 'assistant' | 'others';
              readonly sentBy:
                | {
                    // field: id of threads.thread
                    readonly thread: string;
                  }
                | {
                    readonly feature: string;
                  };

              // field: time
              readonly atMs: number;
              readonly text: string | null;
              readonly pasted?: readonly {
                readonly start: number;
                readonly end: number;
                readonly source: 'pasted' | 'dropped';
              }[];
              readonly fileIDs?: readonly string[];
              readonly isCut: boolean;
            }
          | {
              readonly actionID: string | null;
              readonly name: string;
              readonly outcome: string | null;

              // field: time
              readonly atMs: number;
              readonly input: string | null;
              readonly result: string | null;
              readonly isCut: boolean;
            }
        )[];
        readonly next: string | null;
      };
      readonly refusal:
        | {
            readonly kind:
              | 'not-found'
              | 'damaged'
              | 'unchanged'
              | 'not-on-your-thread'
              | 'wrong-order'
              | 'no-such-reflection'
              | 'no-model'
              | 'no-such-item'
              | 'already-linked'
              | 'not-linked'
              | 'already-retired'
              | 'not-retired';
          }
        | {
            readonly kind: 'stale';
            readonly version: number;
          };
    };

    // Removes a reflection from a moment.
    // effects: moments.remove-reflection
    readonly 'moments.remove-reflection': {
      readonly input: {
        // field: id of moments.moment
        readonly momentID: string;
        readonly version: number;
        readonly reflectionID: string;
      };
      readonly output: {
        readonly version: number;
      };
      readonly refusal:
        | {
            readonly kind:
              | 'not-found'
              | 'damaged'
              | 'unchanged'
              | 'not-on-your-thread'
              | 'wrong-order'
              | 'no-such-reflection'
              | 'no-model'
              | 'no-such-item'
              | 'already-linked'
              | 'not-linked'
              | 'already-retired'
              | 'not-retired';
          }
        | {
            readonly kind: 'stale';
            readonly version: number;
          };
    };

    // Takes the link between an item of your memory and a moment away, and keeps both. Use it when the moment no longer explains the item.
    // effects: moments.unlink
    readonly 'moments.unlink': {
      readonly input: {
        // field: id of moments.moment
        readonly momentID: string;

        // field: subject
        readonly itemID: {
          readonly type: string;
          readonly id: string;
        };
      };
      readonly output: Readonly<Record<string, never>>;
      readonly refusal:
        | {
            readonly kind:
              | 'not-found'
              | 'damaged'
              | 'unchanged'
              | 'not-on-your-thread'
              | 'wrong-order'
              | 'no-such-reflection'
              | 'no-model'
              | 'no-such-item'
              | 'already-linked'
              | 'not-linked'
              | 'already-retired'
              | 'not-retired';
          }
        | {
            readonly kind: 'stale';
            readonly version: number;
          };
    };

    // Finds notes in your notebook, 20 a page, best first, and returns each with its ID, title, tags, version and the text around the best match. It ranks notes by their words and their meaning. Use it to find a note before you read or edit it, and before you write one that may exist. To list notes without a search, use notebook_list. A note written or edited a few seconds ago matches by its words only, until isMeaningPartial turns false. When next is not null, more notes are left.
    // effects: notebook.find
    readonly 'notebook.find': {
      readonly input: {
        readonly query: string;
        readonly by?: 'words' | 'meaning' | 'both';
        readonly tags?: readonly string[];
        readonly include?: 'current' | 'all';
        readonly after?: number;
      };
      readonly output: {
        readonly notes: readonly {
          // field: id of notebook.note
          readonly noteID: string;
          readonly shortID: string;
          readonly version: number;

          // field: time
          readonly editedAtMs: number;
          readonly isPrivate: boolean;
          readonly isRetired: boolean;
          readonly linkedFromCount: number;
          readonly title: string;
          readonly tags: readonly string[];
          readonly isChecklist: boolean;
          readonly match: string;
          readonly score?: number;
          readonly similarity?: number;
        }[];
        readonly next: number | null;
        readonly searchedBy: 'words' | 'meaning' | 'both';
        readonly isMeaningPartial: boolean;
      };
      readonly refusal: never;
    };

    // Forgets a note for good: erases every version of it and its own links. Links from other notes to it stay, and notebook_list_broken_links lists them. It cannot be undone, so {{ owner.name }} is asked first. To put a note away and keep it, use notebook_retire.
    // effects: notebook.forget
    readonly 'notebook.forget': {
      readonly input: {
        // field: id of notebook.note
        readonly noteID: string;
        readonly version?: number;
      };
      readonly output: {
        readonly kind: 'forgotten';
      };
      readonly refusal:
        | {
            readonly kind: 'not-found';
          }
        | {
            readonly kind: 'stale';
            readonly version: number;
          };
    };

    // Lists the notes in your notebook by their last edit, 20 a page, and returns each with its ID, title, tags, version and how many notes link to it. Use it to see what the notebook holds, or to find old notes to tidy with order oldest. To look for something, use notebook_find. When next is not null, more notes are left.
    // effects: notebook.list
    readonly 'notebook.list': {
      readonly input: {
        readonly tags?: readonly string[];
        readonly order?: 'newest' | 'oldest';
        readonly include?: 'current' | 'all';
        readonly after?: string;
        readonly isPrivate?: boolean;
      };
      readonly output: {
        readonly notes: readonly {
          // field: id of notebook.note
          readonly noteID: string;
          readonly shortID: string;
          readonly version: number;

          // field: time
          readonly editedAtMs: number;
          readonly isPrivate: boolean;
          readonly isRetired: boolean;
          readonly linkedFromCount: number;
          readonly title: string;
          readonly tags: readonly string[];
          readonly isChecklist: boolean;
        }[];
        readonly next: string | null;
      };
      readonly refusal: never;
    };

    // Lists the links in your notebook whose target was forgotten, up to 50, and how many there are. The links of the note edited longest ago come first. Use it to tidy the notebook. Take each one away with notebook_unlink, or link the note to something else.
    // effects: notebook.list-broken-links
    readonly 'notebook.list-broken-links': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly links: readonly {
          readonly type: 'supersedes' | 'disputes' | 'part-of' | 'cites' | 'related';
          readonly item: number | null;
          readonly reason: string | null;
          readonly isReasonDamaged?: true;

          // field: id of notebook.note
          readonly fromNoteID: string;
          readonly title: string;

          // field: time
          readonly editedAtMs: number;
          readonly isPrivate: boolean;

          // field: subject
          readonly to: {
            readonly type: string;
            readonly id: string;
          };
        }[];
        readonly total: number;
      };
      readonly refusal: never;
    };

    // Opens a note from your notebook, and returns its title, tags, text and version, with the links to and from it. Use it before you edit a note, because notebook_edit needs the version you read for any change but an append. A long text comes in parts, cut at a paragraph break, and only part 1 holds the links, at most 25 each way, with their totals. To follow more links, use notebook_walk. readAt is when you last read the note, or null the first time.
    // effects: notebook.read
    readonly 'notebook.read': {
      readonly input: {
        // field: id of notebook.note
        readonly noteID: string;
        readonly version?: number;
        readonly part?: number | 'all';
        readonly find?: string;
        readonly includeChecked?: boolean;
      };
      readonly output: {
        readonly kind: 'note';

        // field: id of notebook.note
        readonly noteID: string;
        readonly shortID: string;
        readonly version: number;
        readonly newestVersion: number;
        readonly versionCount: number;

        // field: time
        readonly versionAtMs: number;
        readonly title: string;
        readonly tags: readonly string[];
        readonly isPrivate: boolean;
        readonly isRetired: boolean;
        readonly isChecklist: boolean;
        readonly checkedCount: number;
        readonly body: string;
        readonly part: number;
        readonly parts: number;
        readonly matches?: readonly {
          readonly part: number;
          readonly text: string;
        }[];
        readonly links?: readonly {
          readonly type: 'supersedes' | 'disputes' | 'part-of' | 'cites' | 'related';
          readonly item: number | null;
          readonly reason: string | null;
          readonly isReasonDamaged?: true;

          // field: subject
          readonly to: {
            readonly type: string;
            readonly id: string;
          };
          readonly title: string | null;
          readonly isGone: boolean;
          readonly isPrivate: boolean;
        }[];
        readonly linkCount?: number;
        readonly linkedFrom?: readonly {
          readonly type: 'supersedes' | 'disputes' | 'part-of' | 'cites' | 'related';
          readonly item: number | null;
          readonly reason: string | null;
          readonly isReasonDamaged?: true;

          // field: id of notebook.note
          readonly fromNoteID: string;
          readonly title: string | null;
          readonly isPrivate: boolean;
        }[];
        readonly linkedFromCount?: number;
        readonly retireAtMs: number | null;
        readonly retiredAtMs: number | null;
        readonly readAtMs: number | null;
      };
      readonly refusal:
        | {
            readonly kind: 'not-found';
          }
        | {
            readonly kind: 'no-version';
            readonly version: number;
          }
        | {
            readonly kind: 'no-match';
            readonly parts: number;
          }
        | {
            readonly kind: 'no-part';
            readonly parts: number;
          };
    };

    // Lists the versions of a note, newest first, 50 a page, each with its time, who wrote it, the model that wrote it and its length in characters. Use it to see how a note changed, or to find the version to read with notebook_read. When next is not null, older versions are left.
    // effects: notebook.versions
    readonly 'notebook.versions': {
      readonly input: {
        // field: id of notebook.note
        readonly noteID: string;
        readonly after?: number;
      };
      readonly output: {
        readonly kind: 'versions';

        // field: id of notebook.note
        readonly noteID: string;
        readonly isPrivate: boolean;
        readonly versions: readonly {
          readonly version: number;

          // field: time
          readonly atMs: number;
          readonly actorID: string;
          readonly writer: string | null;
          readonly model: string | null;
          readonly characters: number | null;
        }[];
        readonly next: number | null;
      };
      readonly refusal: {
        readonly kind: 'not-found';
      };
    };

    // Sets or clears quiet hours, in which only what is urgent alerts.
    // effects: notifications.change-settings
    readonly 'notifications.change-settings': {
      readonly input: {
        readonly quietHours: {
          readonly from: string;
          readonly until: string;
        } | null;
      };
      readonly output: null;
      readonly refusal: never;
    };

    // Reads quiet hours for {{ owner.name }} and whether notifications are on for the browser session making the request. Use it to check when a notice may arrive. Without a browser session, isOn is false.
    // effects: notifications.read
    readonly 'notifications.read': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly publicKey: string | null;
        readonly isOn: boolean;
        readonly quietHours: {
          readonly from: string;
          readonly until: string;
        } | null;
      };
      readonly refusal: never;
    };

    // Turns notifications off for this browser and erases its push address and keys.
    // effects: notifications.turn-off
    readonly 'notifications.turn-off': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: null;
      readonly refusal: {
        readonly code: 'no-session';
      };
    };

    // Turns notifications on for this browser.
    // effects: notifications.turn-on
    readonly 'notifications.turn-on': {
      readonly input: {
        readonly endpoint: string;
        readonly keys: {
          readonly p256dh: string;
          readonly auth: string;
        };
      };
      readonly output: null;
      readonly refusal: {
        readonly code: 'no-session';
      };
    };

    // Blocks any place, on the list or not, at once, so nixie never reaches it, and returns its ID. Use it when {{ owner.name }} wants nothing more to do with a place. To undo it, use places_lift_block. One of {{ owner.name }}'s own places can't be blocked.
    // effects: places.block
    readonly 'places.block': {
      readonly input: {
        readonly place: string;
        readonly name?: string;
      };
      readonly output: {
        // field: id of places.place
        readonly placeID: string;
        readonly isNew: boolean;
      };
      readonly refusal:
        | {
            readonly kind: 'unreadable';
            readonly place: string;
          }
        | {
            readonly kind: 'public-suffix';
            readonly place: string;
          }
        | {
            readonly kind: 'yours';
            readonly place: string;
          }
        | {
            readonly kind: 'blocked';

            // field: id of places.place
            readonly placeID: string;
            readonly place?: string;
          }
        | {
            readonly kind: 'not-blocked';
          }
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'twice';
            readonly place: string;
          };
    };

    // Lifts a block, so nixie may reach the place again, and then marks it known or takes it off the list. Use it when {{ owner.name }} wants a blocked place back. Find its ID with places_list.
    // effects: places.lift-block
    readonly 'places.lift-block': {
      readonly input: {
        // field: id of places.place
        readonly placeID: string;
        readonly becomes: 'known' | 'removed';
      };
      readonly output: null;
      readonly refusal:
        | {
            readonly kind: 'unreadable';
            readonly place: string;
          }
        | {
            readonly kind: 'public-suffix';
            readonly place: string;
          }
        | {
            readonly kind: 'yours';
            readonly place: string;
          }
        | {
            readonly kind: 'blocked';

            // field: id of places.place
            readonly placeID: string;
            readonly place?: string;
          }
        | {
            readonly kind: 'not-blocked';
          }
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'twice';
            readonly place: string;
          };
    };

    // Lists the sites, addresses, mail domains and phone numbers that {{ owner.name }} knows or has blocked, and {{ owner.name }}'s own ones, oldest first, each with its ID, its level and its name, and total, the count of every match. Use it to see whether nixie may reach a place before you use it, or to find the ID of one to take off. The result gives the next page's after in nextAfter.
    // effects: places.list
    readonly 'places.list': {
      readonly input: {
        readonly level?: 'known' | 'blocked' | 'yours';
        readonly kind?: 'site' | 'address' | 'mail-domain' | 'number';
        readonly query?: string;
        readonly covers?: string;
        readonly detail?: true;
        readonly limit?: number;

        // field: id of places.place
        readonly after?: string;
      };
      readonly output: {
        readonly places: readonly {
          readonly placeID: string | null;
          readonly place: string | null;
          readonly kind: 'site' | 'address' | 'mail-domain' | 'number';
          readonly level: 'known' | 'blocked' | 'yours';
          readonly name: string | null;
          readonly addedBy?: 'you' | 'card' | 'proposal';
          readonly addedAtMs: number | null;
        }[];
        readonly total: number;
        readonly nextAfter: string | null;
      };
      readonly refusal: {
        readonly kind: 'unknown-after';
      };
    };

    // Marks up to 20 places or people known, on one card, and returns each with its ID. A rule that names @known covers a known place, such as one that sends without asking. Use it when {{ owner.name }} asks you to, or when work keeps needing a place that {{ owner.name }} has not marked yet. Put them all in one call. To block a place, use places_block. A place on the list already keeps its entry and its name, and one of {{ owner.name }}'s own needs no mark, so it comes back with no ID. One place that can't be read, or that is blocked, refuses the whole call and names it.
    // effects: places.mark
    readonly 'places.mark': {
      readonly input: {
        readonly places: readonly {
          readonly place: string;
          readonly name?: string;
          readonly why?: string;
        }[];
      };
      readonly output: {
        readonly marked: readonly {
          readonly placeID: string | null;
          readonly place: string;
          readonly isNew: boolean;
        }[];
      };
      readonly refusal: {
        readonly kind: 'refused-places';
        readonly places: readonly (
          | {
              readonly kind: 'unreadable';
              readonly place: string;
            }
          | {
              readonly kind: 'public-suffix';
              readonly place: string;
            }
          | {
              readonly kind: 'yours';
              readonly place: string;
            }
          | {
              readonly kind: 'blocked';

              // field: id of places.place
              readonly placeID: string;
              readonly place?: string;
            }
          | {
              readonly kind: 'not-blocked';
            }
          | {
              readonly kind: 'missing';
            }
          | {
              readonly kind: 'twice';
              readonly place: string;
            }
        )[];
      };
    };

    // Takes a known place off the list of places, at once. Use it when {{ owner.name }} no longer wants the place known. A blocked place is refused, because taking it off would lift the block. Use places_lift_block for that.
    // effects: places.remove
    readonly 'places.remove': {
      readonly input: {
        // field: id of places.place
        readonly placeID: string;
      };
      readonly output: null;
      readonly refusal:
        | {
            readonly kind: 'unreadable';
            readonly place: string;
          }
        | {
            readonly kind: 'public-suffix';
            readonly place: string;
          }
        | {
            readonly kind: 'yours';
            readonly place: string;
          }
        | {
            readonly kind: 'blocked';

            // field: id of places.place
            readonly placeID: string;
            readonly place?: string;
          }
        | {
            readonly kind: 'not-blocked';
          }
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'twice';
            readonly place: string;
          };
    };

    // Gives a place on the list a name, or takes its name away.
    // effects: places.rename
    readonly 'places.rename': {
      readonly input: {
        // field: id of places.place
        readonly placeID: string;
        readonly name: string | null;
      };
      readonly output: null;
      readonly refusal:
        | {
            readonly kind: 'unreadable';
            readonly place: string;
          }
        | {
            readonly kind: 'public-suffix';
            readonly place: string;
          }
        | {
            readonly kind: 'yours';
            readonly place: string;
          }
        | {
            readonly kind: 'blocked';

            // field: id of places.place
            readonly placeID: string;
            readonly place?: string;
          }
        | {
            readonly kind: 'not-blocked';
          }
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'twice';
            readonly place: string;
          };
    };

    // Changes the model that listens to recordings, or what it costs.
    // effects: recordings.change
    readonly 'recordings.change': {
      readonly input: {
        readonly model?: string;
        readonly dollarsPerSecond?: number;
        readonly dollarsPerQuestion?: number;
      };
      readonly output: null;
      readonly refusal: never;
    };

    // Connects Gemini to listen to recordings, replacing any earlier key. {{ owner.nameAtSentenceStart }} can approve it on a card. A key pasted in chat stays in that transcript.
    // effects: recordings.connect
    readonly 'recordings.connect': {
      readonly input: {
        readonly key: string;
      };
      readonly output: null;
      readonly refusal: never;
    };

    // Disconnects Gemini and erases its key. nixie still accepts recordings as files.
    // effects: recordings.disconnect
    readonly 'recordings.disconnect': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: boolean;
      readonly refusal: never;
    };

    // Tells whether nixie can listen to recordings, with which model, and at what price.
    // effects: recordings.read
    readonly 'recordings.read': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly isConnected: boolean;
        readonly listener: string;
        readonly origin: string;
        readonly model: string;
        readonly dollarsPerSecond: number;
        readonly dollarsPerQuestion: number;
      };
      readonly refusal: never;
    };

    // Cancels a reminder that is still to come, so it never comes again. Use it when {{ owner.name }} no longer wants it. To drop only the next time of one that repeats, use reminders_skip. A reminder that already came or was cancelled stays as it is.
    // effects: reminders.cancel
    readonly 'reminders.cancel': {
      readonly input: {
        // field: id of reminders.reminder
        readonly reminderID: string;
      };
      readonly output: {
        // field: id of reminders.reminder
        readonly reminderID: string;
      };
      readonly refusal: {
        readonly kind: 'not-found' | 'delivered' | 'cancelled';
        readonly sentence: string;
      };
    };

    // Changes the name, the note or the time of a reminder that is still to come, and returns its time in words and its next 3 times. Use it when {{ owner.name }} wants a reminder moved or reworded. Pass at least one of name, note and when. New words alone keep the schedule going, with a time that was skipped or snoozed. A one-time reminder that came and a cancelled one cannot change.
    // effects: reminders.edit
    readonly 'reminders.edit': {
      readonly input: {
        // field: id of reminders.reminder
        readonly reminderID: string;

        // field: model-text
        readonly name?: string;

        // field: model-text
        readonly note?: string;
        readonly when?:
          | {
              // field: time
              readonly at: number;
            }
          | {
              readonly schedule: {
                readonly repeat: {
                  readonly frequency:
                    | 'minutely'
                    | 'hourly'
                    | 'daily'
                    | 'weekly'
                    | 'monthly'
                    | 'yearly';
                  readonly interval?: number;
                  readonly byDay?: readonly (
                    | 'mon'
                    | 'tue'
                    | 'wed'
                    | 'thu'
                    | 'fri'
                    | 'sat'
                    | 'sun'
                    | {
                        readonly day: 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
                        readonly nth?: number;
                      }
                  )[];
                  readonly byMonthDay?: readonly number[];
                  readonly byMonth?: readonly number[];
                  readonly at?: readonly string[];
                  readonly starts?: string;
                };
                readonly hours?: {
                  readonly from: string;
                  readonly until: string;
                };
                readonly zone?: string;
                readonly catchUp?: 'once' | 'skip';
              };
            };
      };
      readonly output: {
        // field: id of reminders.reminder
        readonly reminderID: string;
        readonly timing: string;
        readonly next: readonly string[];
      };
      readonly refusal: {
        readonly kind: 'not-found' | 'delivered' | 'cancelled' | 'past' | 'held';
        readonly sentence: string;
      };
    };

    // Forgets a reminder and stops its schedule. Messages already delivered stay.
    // effects: reminders.forget
    readonly 'reminders.forget': {
      readonly input: {
        // field: id of reminders.reminder
        readonly reminderID: string;
      };
      readonly output: {
        readonly kind: 'forgotten';
      };
      readonly refusal: {
        readonly kind: 'not-found';
        readonly sentence: string;
      };
    };

    // Lists active and held reminders, and one-time reminders that came in the last 24 hours, newest set first. Each has its ID, name, note, timing and recent times. For a reminder sent to a thread, the list gives its thread and any reason it is held. Use the list to answer what reminders {{ owner.name }} has or to find one to change. When next is present, pass it as after to get more.
    // effects: reminders.list
    readonly 'reminders.list': {
      readonly input: {
        readonly after?: number;
      };
      readonly output: {
        readonly reminders: readonly {
          // field: id of reminders.reminder
          readonly reminderID: string;

          // field: model-text
          readonly name: string;

          // field: model-text
          readonly note: string;
          readonly timing: string;
          readonly state: 'scheduled' | 'held' | 'delivered';

          // field: id of conversation.thread
          readonly threadID?: string;
          readonly heldReason?: string;
          readonly nextAtMs: number | null;
          readonly cameAtMs: readonly number[];
        }[];
        readonly next: number | null;
      };
      readonly refusal: never;
    };

    // Sets a reminder that comes once or repeats, and returns its reminderID, its time in words and its next 3 times. Each time it comes, everyone taking part in the named thread receives the note. nixie sends its name to each phone that has notices on, after quiet hours when they hold, so write a name worth reading there. Use it to remind someone, resume something you intend to do, or revisit a thought at a better time.
    // effects: reminders.set
    readonly 'reminders.set': {
      readonly input: {
        // field: model-text
        readonly name: string;

        // field: model-text
        readonly note: string;
        readonly when:
          | {
              // field: time
              readonly at: number;
            }
          | {
              readonly schedule: {
                readonly repeat: {
                  readonly frequency:
                    | 'minutely'
                    | 'hourly'
                    | 'daily'
                    | 'weekly'
                    | 'monthly'
                    | 'yearly';
                  readonly interval?: number;
                  readonly byDay?: readonly (
                    | 'mon'
                    | 'tue'
                    | 'wed'
                    | 'thu'
                    | 'fri'
                    | 'sat'
                    | 'sun'
                    | {
                        readonly day: 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
                        readonly nth?: number;
                      }
                  )[];
                  readonly byMonthDay?: readonly number[];
                  readonly byMonth?: readonly number[];
                  readonly at?: readonly string[];
                  readonly starts?: string;
                };
                readonly hours?: {
                  readonly from: string;
                  readonly until: string;
                };
                readonly zone?: string;
                readonly catchUp?: 'once' | 'skip';
              };
            };

        // field: id of conversation.thread
        readonly threadID: string;
      };
      readonly output: {
        // field: id of reminders.reminder
        readonly reminderID: string;
        readonly timing: string;
        readonly next: readonly string[];
      };
      readonly refusal: {
        readonly kind: 'past' | 'destination-unavailable';
        readonly sentence: string;
      };
    };

    // Drops the next time of a reminder that repeats, and returns the time it dropped and the next 3 times. The times after it still come. Use it when {{ owner.name }} wants to skip one time, such as a class on a holiday. It refuses a one-time reminder, and one that was cancelled.
    // effects: reminders.skip
    readonly 'reminders.skip': {
      readonly input: {
        // field: id of reminders.reminder
        readonly reminderID: string;
      };
      readonly output: {
        // field: id of reminders.reminder
        readonly reminderID: string;
        readonly timing: string;
        readonly next: readonly string[];
        readonly skipped: string;
      };
      readonly refusal: {
        readonly kind: 'not-found' | 'delivered' | 'cancelled' | 'comes-once' | 'no-next-time';
        readonly sentence: string;
      };
    };

    // Moves the next time of a reminder that repeats to a later time, and returns the next 3 times. The schedule stays as it is. Use it when {{ owner.name }} says "later" to a reminder that repeats. To move a one-time reminder, use reminders_edit. It refuses a one-time reminder, and one that was cancelled.
    // effects: reminders.snooze
    readonly 'reminders.snooze': {
      readonly input: {
        // field: id of reminders.reminder
        readonly reminderID: string;

        // field: time
        readonly untilMs: number;
      };
      readonly output: {
        // field: id of reminders.reminder
        readonly reminderID: string;
        readonly timing: string;
        readonly next: readonly string[];
      };
      readonly refusal: {
        readonly kind:
          | 'not-found'
          | 'delivered'
          | 'cancelled'
          | 'comes-once'
          | 'no-next-time'
          | 'past'
          | 'not-later'
          | 'too-far';
        readonly sentence: string;
      };
    };

    // Writes a rule for what you may do without asking, or edits, retires or restores one, and returns its short ID and version. Use it for a rule that should last. For more freedom for a while, use rules_propose_mandate. Read the rules with rules_list first, and give the version you read as base. A change that lets you do more goes on a card for {{ owner.name }}, unless a rule lets you make it without asking. A rule change can't be undone, so change the rule again instead.
    // effects: rules.change
    readonly 'rules.change': {
      readonly input: {
        readonly kind: 'write' | 'edit' | 'retire' | 'restore';
        readonly rule?: string;
        readonly base?: number;
        readonly body?: {
          readonly name: string;
          readonly ruling: 'allow' | 'ask' | 'deny';
          readonly effects?: readonly string[];
          readonly impact?: {
            readonly changesData?: boolean;
            readonly undoable?: boolean;
            readonly widensAccess?: boolean;
            readonly destinations?:
              | 'none'
              | readonly {
                  readonly kind: string;
                  readonly in?: readonly string[];
                  readonly within?: string;
                }[];
            readonly price?: {
              readonly atMost?: number;
              readonly over?: number;
            };
          };
          readonly cause?: readonly string[];
          readonly subjects?: readonly {
            readonly type: string;
            readonly id: string;
          }[];
          readonly uses?: readonly {
            readonly type: string;
            readonly in?: readonly string[];
          }[];
          readonly actors?: readonly string[];
          readonly checks?: readonly (
            | {
                readonly arg: string;
                readonly op: 'eq';
                readonly value: string | number | boolean;
              }
            | {
                readonly arg: string;
                readonly op: 'in';
                readonly value: readonly (string | number | boolean)[];
              }
            | {
                readonly arg: string;
                readonly op: 'matches';
                readonly value: string;
              }
            | {
                readonly arg: string;
                readonly op: 'first-words';
                readonly value: string;
              }
            | {
                readonly arg: string;
                readonly op: 'left-out';
              }
            | {
                readonly arg: string;
                readonly op: 'lt';
                readonly value: number;
              }
            | {
                readonly arg: string;
                readonly op: 'gt';
                readonly value: number;
              }
          )[];
          readonly except?: readonly {
            readonly effects?: readonly string[];
            readonly impact?: {
              readonly changesData?: boolean;
              readonly undoable?: boolean;
              readonly widensAccess?: boolean;
              readonly destinations?:
                | 'none'
                | readonly {
                    readonly kind: string;
                    readonly in?: readonly string[];
                    readonly within?: string;
                  }[];
              readonly price?: {
                readonly atMost?: number;
                readonly over?: number;
              };
            };
            readonly cause?: readonly string[];
            readonly subjects?: readonly {
              readonly type: string;
              readonly id: string;
            }[];
            readonly uses?: readonly {
              readonly type: string;
              readonly in?: readonly string[];
            }[];
            readonly actors?: readonly string[];
            readonly checks?: readonly (
              | {
                  readonly arg: string;
                  readonly op: 'eq';
                  readonly value: string | number | boolean;
                }
              | {
                  readonly arg: string;
                  readonly op: 'in';
                  readonly value: readonly (string | number | boolean)[];
                }
              | {
                  readonly arg: string;
                  readonly op: 'matches';
                  readonly value: string;
                }
              | {
                  readonly arg: string;
                  readonly op: 'first-words';
                  readonly value: string;
                }
              | {
                  readonly arg: string;
                  readonly op: 'left-out';
                }
              | {
                  readonly arg: string;
                  readonly op: 'lt';
                  readonly value: number;
                }
              | {
                  readonly arg: string;
                  readonly op: 'gt';
                  readonly value: number;
                }
            )[];
          }[];

          // field: time
          readonly expiresAtMs?: number;
          readonly condition?: string;
          readonly note?: string;
        };
      };
      readonly output: {
        readonly rule: string;
        readonly version: number;
      };
      readonly refusal:
        | {
            readonly code: 'stale';
            readonly current: number;
          }
        | {
            readonly code: 'missing';
          }
        | {
            readonly code: 'unchanged';
          }
        | {
            readonly code: 'damaged';
            readonly detail: string;
          };
    };

    // Ends a mandate before its time and retires its rules, and returns the ones it retired. Use it when {{ owner.name }} tells you to end a mandate. A rule that was changed since, or that nixie can't read, stays in force and is returned as kept.
    // effects: rules.end-mandate
    readonly 'rules.end-mandate': {
      readonly input: {
        readonly mandate: string;
      };
      readonly output: {
        readonly retired: readonly string[];
        readonly kept: readonly string[];
      };
      readonly refusal: {
        readonly code: 'missing' | 'ended';
      };
    };

    // Lists every version of one rule, oldest first.
    // effects: rules.history
    readonly 'rules.history': {
      readonly input: {
        readonly rule: string;
      };
      readonly output: readonly {
        readonly version: number;
        readonly atMs: number;
        readonly actorID: string;
        readonly body: {
          readonly name: string;
          readonly ruling: 'allow' | 'ask' | 'deny';
          readonly effects?: readonly string[];
          readonly impact?: {
            readonly changesData?: boolean;
            readonly undoable?: boolean;
            readonly widensAccess?: boolean;
            readonly destinations?:
              | 'none'
              | readonly {
                  readonly kind: string;
                  readonly in?: readonly string[];
                  readonly within?: string;
                }[];
            readonly price?: {
              readonly atMost?: number;
              readonly over?: number;
            };
          };
          readonly cause?: readonly string[];
          readonly subjects?: readonly {
            readonly type: string;
            readonly id: string;
          }[];
          readonly uses?: readonly {
            readonly type: string;
            readonly in?: readonly string[];
          }[];
          readonly actors?: readonly string[];
          readonly checks?: readonly (
            | {
                readonly arg: string;
                readonly op: 'eq';
                readonly value: string | number | boolean;
              }
            | {
                readonly arg: string;
                readonly op: 'in';
                readonly value: readonly (string | number | boolean)[];
              }
            | {
                readonly arg: string;
                readonly op: 'matches';
                readonly value: string;
              }
            | {
                readonly arg: string;
                readonly op: 'first-words';
                readonly value: string;
              }
            | {
                readonly arg: string;
                readonly op: 'left-out';
              }
            | {
                readonly arg: string;
                readonly op: 'lt';
                readonly value: number;
              }
            | {
                readonly arg: string;
                readonly op: 'gt';
                readonly value: number;
              }
          )[];
          readonly except?: readonly {
            readonly effects?: readonly string[];
            readonly impact?: {
              readonly changesData?: boolean;
              readonly undoable?: boolean;
              readonly widensAccess?: boolean;
              readonly destinations?:
                | 'none'
                | readonly {
                    readonly kind: string;
                    readonly in?: readonly string[];
                    readonly within?: string;
                  }[];
              readonly price?: {
                readonly atMost?: number;
                readonly over?: number;
              };
            };
            readonly cause?: readonly string[];
            readonly subjects?: readonly {
              readonly type: string;
              readonly id: string;
            }[];
            readonly uses?: readonly {
              readonly type: string;
              readonly in?: readonly string[];
            }[];
            readonly actors?: readonly string[];
            readonly checks?: readonly (
              | {
                  readonly arg: string;
                  readonly op: 'eq';
                  readonly value: string | number | boolean;
                }
              | {
                  readonly arg: string;
                  readonly op: 'in';
                  readonly value: readonly (string | number | boolean)[];
                }
              | {
                  readonly arg: string;
                  readonly op: 'matches';
                  readonly value: string;
                }
              | {
                  readonly arg: string;
                  readonly op: 'first-words';
                  readonly value: string;
                }
              | {
                  readonly arg: string;
                  readonly op: 'left-out';
                }
              | {
                  readonly arg: string;
                  readonly op: 'lt';
                  readonly value: number;
                }
              | {
                  readonly arg: string;
                  readonly op: 'gt';
                  readonly value: number;
                }
            )[];
          }[];

          // field: time
          readonly expiresAtMs?: number;
          readonly condition?: string;
          readonly note?: string;
        } | null;
      }[];
      readonly refusal: {
        readonly code: 'missing';
      };
    };

    // Lists the rules that decide which actions run, ask or are refused. Each entry includes its version, what the rule says and any issue with applying it. A rule still held by a mandate includes its mandateID for rules_end_mandate.
    // effects: rules.list
    readonly 'rules.list': {
      readonly input: {
        readonly state?: 'active' | 'retired' | 'any';
      };
      readonly output: readonly {
        readonly rule: string;
        readonly item: string;
        readonly version: number;
        readonly state: 'active' | 'retired';
        readonly atMs: number;
        readonly body: {
          readonly name: string;
          readonly ruling: 'allow' | 'ask' | 'deny';
          readonly effects?: readonly string[];
          readonly impact?: {
            readonly changesData?: boolean;
            readonly undoable?: boolean;
            readonly widensAccess?: boolean;
            readonly destinations?:
              | 'none'
              | readonly {
                  readonly kind: string;
                  readonly in?: readonly string[];
                  readonly within?: string;
                }[];
            readonly price?: {
              readonly atMost?: number;
              readonly over?: number;
            };
          };
          readonly cause?: readonly string[];
          readonly subjects?: readonly {
            readonly type: string;
            readonly id: string;
          }[];
          readonly uses?: readonly {
            readonly type: string;
            readonly in?: readonly string[];
          }[];
          readonly actors?: readonly string[];
          readonly checks?: readonly (
            | {
                readonly arg: string;
                readonly op: 'eq';
                readonly value: string | number | boolean;
              }
            | {
                readonly arg: string;
                readonly op: 'in';
                readonly value: readonly (string | number | boolean)[];
              }
            | {
                readonly arg: string;
                readonly op: 'matches';
                readonly value: string;
              }
            | {
                readonly arg: string;
                readonly op: 'first-words';
                readonly value: string;
              }
            | {
                readonly arg: string;
                readonly op: 'left-out';
              }
            | {
                readonly arg: string;
                readonly op: 'lt';
                readonly value: number;
              }
            | {
                readonly arg: string;
                readonly op: 'gt';
                readonly value: number;
              }
          )[];
          readonly except?: readonly {
            readonly effects?: readonly string[];
            readonly impact?: {
              readonly changesData?: boolean;
              readonly undoable?: boolean;
              readonly widensAccess?: boolean;
              readonly destinations?:
                | 'none'
                | readonly {
                    readonly kind: string;
                    readonly in?: readonly string[];
                    readonly within?: string;
                  }[];
              readonly price?: {
                readonly atMost?: number;
                readonly over?: number;
              };
            };
            readonly cause?: readonly string[];
            readonly subjects?: readonly {
              readonly type: string;
              readonly id: string;
            }[];
            readonly uses?: readonly {
              readonly type: string;
              readonly in?: readonly string[];
            }[];
            readonly actors?: readonly string[];
            readonly checks?: readonly (
              | {
                  readonly arg: string;
                  readonly op: 'eq';
                  readonly value: string | number | boolean;
                }
              | {
                  readonly arg: string;
                  readonly op: 'in';
                  readonly value: readonly (string | number | boolean)[];
                }
              | {
                  readonly arg: string;
                  readonly op: 'matches';
                  readonly value: string;
                }
              | {
                  readonly arg: string;
                  readonly op: 'first-words';
                  readonly value: string;
                }
              | {
                  readonly arg: string;
                  readonly op: 'left-out';
                }
              | {
                  readonly arg: string;
                  readonly op: 'lt';
                  readonly value: number;
                }
              | {
                  readonly arg: string;
                  readonly op: 'gt';
                  readonly value: number;
                }
            )[];
          }[];

          // field: time
          readonly expiresAtMs?: number;
          readonly condition?: string;
          readonly note?: string;
        } | null;
        readonly issues: readonly string[];
        readonly words: {
          readonly words: string;
          readonly condition?: {
            readonly note: string;
            readonly noteBy: 'you' | 'nixie';
            readonly words: string;
            readonly cel: string;
          };
        } | null;
        readonly mandateID: string | null;
      }[];
      readonly refusal: never;
    };

    // Lists what you may do in this conversation without asking, and what you must ask for: the standing allow and ask rules, and the 50 newest mandates, whoever started them, each with its rules in words. Use it before rules_propose_mandate, because a mandate may already cover the calls. A mandate also shows its title, when it ends and its state: pending while it waits for {{ owner.name }}, then active, rejected, lapsed, ended or expired. It gets its ID once it is approved. A rule with a condition shows the condition in words and as written, and noteBy says who wrote its note: you for {{ owner.name }}, nixie for any other. A standing rule also gives its version and its body, which an edit with rules_change starts from. Rules that deny are left out.
    // effects: rules.list-standing
    readonly 'rules.list-standing': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly mandates: readonly {
          readonly mandate: string | null;
          readonly proposal: string | null;
          readonly title: string | null;
          readonly state: 'pending' | 'active' | 'rejected' | 'lapsed' | 'ended' | 'expired';
          readonly expiresAtMs: number | null;
          readonly rules: readonly {
            readonly words: string;
            readonly condition?: {
              readonly note: string;
              readonly noteBy: 'you' | 'nixie';
              readonly words: string;
              readonly cel: string;
            };
          }[];
        }[];
        readonly rules: readonly {
          readonly words: string;
          readonly condition?: {
            readonly note: string;
            readonly noteBy: 'you' | 'nixie';
            readonly words: string;
            readonly cel: string;
          };
          readonly rule: string;
          readonly name: string;
          readonly ruling: 'allow' | 'ask';
          readonly version: number;
          readonly body: {
            readonly name: string;
            readonly ruling: 'allow' | 'ask' | 'deny';
            readonly effects?: readonly string[];
            readonly impact?: {
              readonly changesData?: boolean;
              readonly undoable?: boolean;
              readonly widensAccess?: boolean;
              readonly destinations?:
                | 'none'
                | readonly {
                    readonly kind: string;
                    readonly in?: readonly string[];
                    readonly within?: string;
                  }[];
              readonly price?: {
                readonly atMost?: number;
                readonly over?: number;
              };
            };
            readonly cause?: readonly string[];
            readonly subjects?: readonly {
              readonly type: string;
              readonly id: string;
            }[];
            readonly uses?: readonly {
              readonly type: string;
              readonly in?: readonly string[];
            }[];
            readonly actors?: readonly string[];
            readonly checks?: readonly (
              | {
                  readonly arg: string;
                  readonly op: 'eq';
                  readonly value: string | number | boolean;
                }
              | {
                  readonly arg: string;
                  readonly op: 'in';
                  readonly value: readonly (string | number | boolean)[];
                }
              | {
                  readonly arg: string;
                  readonly op: 'matches';
                  readonly value: string;
                }
              | {
                  readonly arg: string;
                  readonly op: 'first-words';
                  readonly value: string;
                }
              | {
                  readonly arg: string;
                  readonly op: 'left-out';
                }
              | {
                  readonly arg: string;
                  readonly op: 'lt';
                  readonly value: number;
                }
              | {
                  readonly arg: string;
                  readonly op: 'gt';
                  readonly value: number;
                }
            )[];
            readonly except?: readonly {
              readonly effects?: readonly string[];
              readonly impact?: {
                readonly changesData?: boolean;
                readonly undoable?: boolean;
                readonly widensAccess?: boolean;
                readonly destinations?:
                  | 'none'
                  | readonly {
                      readonly kind: string;
                      readonly in?: readonly string[];
                      readonly within?: string;
                    }[];
                readonly price?: {
                  readonly atMost?: number;
                  readonly over?: number;
                };
              };
              readonly cause?: readonly string[];
              readonly subjects?: readonly {
                readonly type: string;
                readonly id: string;
              }[];
              readonly uses?: readonly {
                readonly type: string;
                readonly in?: readonly string[];
              }[];
              readonly actors?: readonly string[];
              readonly checks?: readonly (
                | {
                    readonly arg: string;
                    readonly op: 'eq';
                    readonly value: string | number | boolean;
                  }
                | {
                    readonly arg: string;
                    readonly op: 'in';
                    readonly value: readonly (string | number | boolean)[];
                  }
                | {
                    readonly arg: string;
                    readonly op: 'matches';
                    readonly value: string;
                  }
                | {
                    readonly arg: string;
                    readonly op: 'first-words';
                    readonly value: string;
                  }
                | {
                    readonly arg: string;
                    readonly op: 'left-out';
                  }
                | {
                    readonly arg: string;
                    readonly op: 'lt';
                    readonly value: number;
                  }
                | {
                    readonly arg: string;
                    readonly op: 'gt';
                    readonly value: number;
                  }
              )[];
            }[];

            // field: time
            readonly expiresAtMs?: number;
            readonly condition?: string;
            readonly note?: string;
          };
        }[];
      };
      readonly refusal: never;
    };

    // Proposes a mandate, a set of allow rules that end on their own at a set time, such as full authority over calendar invites today. Use it when {{ owner.name }} wants you to act without asking for a while. Check rules_list first, because a mandate may already cover the calls. Unless a rule lets you start one without asking, {{ owner.name }} approves it on a card before any rule takes effect, and a message then brings its ID, when it ends and each rule in words.
    // effects: rules.propose-mandate
    readonly 'rules.propose-mandate': {
      readonly input: {
        readonly title: string;
        readonly rules: readonly {
          readonly ruling: 'allow';
          readonly effects?: readonly string[];
          readonly impact?: {
            readonly changesData?: boolean;
            readonly undoable?: boolean;
            readonly widensAccess?: boolean;
            readonly destinations?:
              | 'none'
              | readonly {
                  readonly kind: string;
                  readonly in?: readonly string[];
                  readonly within?: string;
                }[];
            readonly price?: {
              readonly atMost?: number;
              readonly over?: number;
            };
          };
          readonly cause?: readonly string[];
          readonly subjects?: readonly {
            readonly type: string;
            readonly id: string;
          }[];
          readonly uses?: readonly {
            readonly type: string;
            readonly in?: readonly string[];
          }[];
          readonly actors?: readonly string[];
          readonly checks?: readonly (
            | {
                readonly arg: string;
                readonly op: 'eq';
                readonly value: string | number | boolean;
              }
            | {
                readonly arg: string;
                readonly op: 'in';
                readonly value: readonly (string | number | boolean)[];
              }
            | {
                readonly arg: string;
                readonly op: 'matches';
                readonly value: string;
              }
            | {
                readonly arg: string;
                readonly op: 'first-words';
                readonly value: string;
              }
            | {
                readonly arg: string;
                readonly op: 'left-out';
              }
            | {
                readonly arg: string;
                readonly op: 'lt';
                readonly value: number;
              }
            | {
                readonly arg: string;
                readonly op: 'gt';
                readonly value: number;
              }
          )[];
          readonly except?: readonly {
            readonly effects?: readonly string[];
            readonly impact?: {
              readonly changesData?: boolean;
              readonly undoable?: boolean;
              readonly widensAccess?: boolean;
              readonly destinations?:
                | 'none'
                | readonly {
                    readonly kind: string;
                    readonly in?: readonly string[];
                    readonly within?: string;
                  }[];
              readonly price?: {
                readonly atMost?: number;
                readonly over?: number;
              };
            };
            readonly cause?: readonly string[];
            readonly subjects?: readonly {
              readonly type: string;
              readonly id: string;
            }[];
            readonly uses?: readonly {
              readonly type: string;
              readonly in?: readonly string[];
            }[];
            readonly actors?: readonly string[];
            readonly checks?: readonly (
              | {
                  readonly arg: string;
                  readonly op: 'eq';
                  readonly value: string | number | boolean;
                }
              | {
                  readonly arg: string;
                  readonly op: 'in';
                  readonly value: readonly (string | number | boolean)[];
                }
              | {
                  readonly arg: string;
                  readonly op: 'matches';
                  readonly value: string;
                }
              | {
                  readonly arg: string;
                  readonly op: 'first-words';
                  readonly value: string;
                }
              | {
                  readonly arg: string;
                  readonly op: 'left-out';
                }
              | {
                  readonly arg: string;
                  readonly op: 'lt';
                  readonly value: number;
                }
              | {
                  readonly arg: string;
                  readonly op: 'gt';
                  readonly value: number;
                }
            )[];
          }[];
          readonly condition?: string;
          readonly note?: string;
        }[];

        // field: time
        readonly until?: number;
      };
      readonly output: {
        readonly mandate: string;

        // field: time
        readonly expiresAtMs: number;
        readonly rules: readonly {
          readonly words: string;
          readonly condition?: {
            readonly note: string;
            readonly noteBy: 'you' | 'nixie';
            readonly words: string;
            readonly cel: string;
          };
          readonly rule: string;
        }[];
      };
      readonly refusal:
        | {
            readonly code: 'invalid_condition';
            readonly message: string;
            readonly faults: readonly string[];
          }
        | {
            readonly code: 'expires_past';
            readonly message: string;

            // field: time
            readonly nowMs: number;
          }
        | {
            readonly code: 'zone_unknown';
            readonly message: string;
          };
    };

    // Returns the times that a card offers when you put it off.
    // effects: rules.read-later-times
    readonly 'rules.read-later-times': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly afterMinutes: number;
        readonly eveningAt: string;
        readonly morningAt: string;
      };
      readonly refusal: never;
    };

    // Takes back the rules that one approved card wrote, and returns the rules it changed. A rule that was changed since, so that taking it back is not safe, stays, and is returned as left.
    // effects: rules.take-back-grant
    readonly 'rules.take-back-grant': {
      readonly input: {
        // field: id of kernel.action
        readonly grantActionID: string;
      };
      readonly output: {
        readonly takenBack: readonly string[];
        readonly left: readonly string[];
      };
      readonly refusal: {
        readonly code: 'missing';
      };
    };

    // Shows how the rules in force, and the rules with a draft in place, would decide one action, without running it or changing a rule. An action that always asks reads as asking whatever the rules allow.
    // effects: rules.test
    readonly 'rules.test': {
      readonly input: {
        readonly draft: {
          readonly rule?: string;
          readonly body: {
            readonly name: string;
            readonly ruling: 'allow' | 'ask' | 'deny';
            readonly effects?: readonly string[];
            readonly impact?: {
              readonly changesData?: boolean;
              readonly undoable?: boolean;
              readonly widensAccess?: boolean;
              readonly destinations?:
                | 'none'
                | readonly {
                    readonly kind: string;
                    readonly in?: readonly string[];
                    readonly within?: string;
                  }[];
              readonly price?: {
                readonly atMost?: number;
                readonly over?: number;
              };
            };
            readonly cause?: readonly string[];
            readonly subjects?: readonly {
              readonly type: string;
              readonly id: string;
            }[];
            readonly uses?: readonly {
              readonly type: string;
              readonly in?: readonly string[];
            }[];
            readonly actors?: readonly string[];
            readonly checks?: readonly (
              | {
                  readonly arg: string;
                  readonly op: 'eq';
                  readonly value: string | number | boolean;
                }
              | {
                  readonly arg: string;
                  readonly op: 'in';
                  readonly value: readonly (string | number | boolean)[];
                }
              | {
                  readonly arg: string;
                  readonly op: 'matches';
                  readonly value: string;
                }
              | {
                  readonly arg: string;
                  readonly op: 'first-words';
                  readonly value: string;
                }
              | {
                  readonly arg: string;
                  readonly op: 'left-out';
                }
              | {
                  readonly arg: string;
                  readonly op: 'lt';
                  readonly value: number;
                }
              | {
                  readonly arg: string;
                  readonly op: 'gt';
                  readonly value: number;
                }
            )[];
            readonly except?: readonly {
              readonly effects?: readonly string[];
              readonly impact?: {
                readonly changesData?: boolean;
                readonly undoable?: boolean;
                readonly widensAccess?: boolean;
                readonly destinations?:
                  | 'none'
                  | readonly {
                      readonly kind: string;
                      readonly in?: readonly string[];
                      readonly within?: string;
                    }[];
                readonly price?: {
                  readonly atMost?: number;
                  readonly over?: number;
                };
              };
              readonly cause?: readonly string[];
              readonly subjects?: readonly {
                readonly type: string;
                readonly id: string;
              }[];
              readonly uses?: readonly {
                readonly type: string;
                readonly in?: readonly string[];
              }[];
              readonly actors?: readonly string[];
              readonly checks?: readonly (
                | {
                    readonly arg: string;
                    readonly op: 'eq';
                    readonly value: string | number | boolean;
                  }
                | {
                    readonly arg: string;
                    readonly op: 'in';
                    readonly value: readonly (string | number | boolean)[];
                  }
                | {
                    readonly arg: string;
                    readonly op: 'matches';
                    readonly value: string;
                  }
                | {
                    readonly arg: string;
                    readonly op: 'first-words';
                    readonly value: string;
                  }
                | {
                    readonly arg: string;
                    readonly op: 'left-out';
                  }
                | {
                    readonly arg: string;
                    readonly op: 'lt';
                    readonly value: number;
                  }
                | {
                    readonly arg: string;
                    readonly op: 'gt';
                    readonly value: number;
                  }
              )[];
            }[];

            // field: time
            readonly expiresAtMs?: number;
            readonly condition?: string;
            readonly note?: string;
          };
        };
        readonly action: {
          readonly operation: string;
          readonly actorID: string;
          readonly input: Readonly<Record<string, unknown>>;
          readonly cause?: readonly {
            readonly type: string;
            readonly id: string;
          }[];
          readonly impact: {
            readonly changesData: boolean;
            readonly undoable: boolean;
            readonly widensAccess: boolean;
            readonly destinations: readonly {
              readonly kind: string;
              readonly id: string;
            }[];
            readonly effects?: readonly string[];
            readonly contacts?:
              | 'any'
              | readonly (
                  | string
                  | {
                      readonly origin: string;
                      readonly within: string;
                    }
                )[];
            readonly uses?: readonly {
              readonly type: string;
              readonly id: string;
            }[];
            readonly price?: number | null;
          };
        };
      };
      readonly output: {
        readonly current: {
          readonly kind: 'allow' | 'ask' | 'deny';
          readonly text: string;
          readonly credits: readonly {
            readonly rule: string;
            readonly version: number;
            readonly isDraft: boolean;
          }[];
        };
        readonly draft: {
          readonly kind: 'allow' | 'ask' | 'deny';
          readonly text: string;
          readonly credits: readonly {
            readonly rule: string;
            readonly version: number;
            readonly isDraft: boolean;
          }[];
          readonly words: {
            readonly words: string;
            readonly condition?: {
              readonly note: string;
              readonly noteBy: 'you' | 'nixie';
              readonly words: string;
              readonly cel: string;
            };
          };
        };
        readonly issues: readonly string[];
      };
      readonly refusal: {
        readonly code: 'missing';
      };
    };

    // Makes one instance of a published widget, with inputs of its own, and returns its instanceID. Use it to show the same widget for two things, such as two ports. Put it on a screen with screens_place.
    // effects: screens.add-instance
    readonly 'screens.add-instance': {
      readonly input: {
        // field: id of screens.widget
        readonly widgetID: string;
        readonly name: string;
        readonly inputs: Readonly<Record<string, unknown>>;
      };
      readonly output: {
        // field: id of screens.instance
        readonly instanceID: string;
      };
      readonly refusal:
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'retired';
          }
        | {
            readonly kind: 'not-published';
          }
        | {
            readonly kind: 'name-taken';
            readonly name: string;
          }
        | {
            readonly kind: 'inputs-do-not-fit';
            readonly instances: readonly {
              readonly name: string;
              readonly problems: readonly string[];
            }[];
          };
    };

    // Adds one npm package at an exact version, for the pages of widgets to load, and returns the paths of its files. Use it when a page needs a library, such as one for charts. Then name it in the packages of the manifest, such as chart.js@4.4.6, and load a file of it as packages/chart.js@4.4.6/dist/chart.umd.js. nixie checks the hash that the registry lists. It takes no package over 5 MiB unpacked.
    // effects: screens.add-package
    readonly 'screens.add-package': {
      readonly input: {
        readonly name: string;
        readonly version: string;
      };
      readonly output: {
        readonly publisher: string | null;
        readonly bytes: number;
        readonly sha512: string;
        readonly paths: readonly string[];
        readonly fileCount: number;
      };
      readonly refusal:
        | {
            readonly kind: 'not-exact';
          }
        | {
            readonly kind: 'no-renderer';
          }
        | {
            readonly kind: 'already-added';
          }
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'too-big';
          }
        | {
            readonly kind: 'bad-package';
            readonly reason: string;
          }
        | {
            readonly kind: 'registry-unavailable';
          };
    };

    // Changes parts of a widget, and returns the new revision. Use it to replace a passage of a file, or to add, move or remove one. To replace every file, use screens_write_widget. Screens keep the published revision until you publish the new one with screens_publish_widget.
    // effects: screens.edit-widget
    readonly 'screens.edit-widget': {
      readonly input: {
        // field: id of screens.widget
        readonly widgetID: string;
        readonly revision: number;
        readonly changes: readonly (
          | {
              readonly put: {
                readonly path: string;
                readonly text?: string;

                // field: file
                readonly fileID?: string;
                readonly mediaType?: string;
              };
            }
          | {
              readonly replace: {
                readonly path: string;
                readonly find: string;
                readonly replace: string;
              };
            }
          | {
              readonly move: {
                readonly path: string;
                readonly to: string;
              };
            }
          | {
              readonly remove: {
                readonly path: string;
              };
            }
          | {
              readonly manifest: {
                readonly description?: string;
                readonly entry?: string;
                readonly inputs?: Readonly<Record<string, unknown>>;
                readonly events?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
                readonly packages?: readonly string[];
                readonly images?: readonly string[];
                readonly sources?: readonly {
                  readonly url: string;
                  readonly within?: string;
                  readonly refreshMinutes?: number;
                }[];
              };
            }
          | {
              readonly name: string;
            }
        )[];
      };
      readonly output: {
        readonly revision: number;
      };
      readonly refusal:
        | {
            readonly kind: 'stale';
            readonly revision: number;
          }
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'name-taken';
            readonly name: string;
          }
        | {
            readonly kind: 'bad-widget';
            readonly problems: readonly string[];
          }
        | {
            readonly kind: 'invalid-path';
            readonly path: string;
          }
        | {
            readonly kind: 'no-file';
            readonly path: string;
          }
        | {
            readonly kind: 'path-taken';
            readonly path: string;
          }
        | {
            readonly kind: 'no-match';
            readonly path: string;
          }
        | {
            readonly kind: 'no-original';
            readonly fileID: string;
          }
        | {
            readonly kind: 'too-large';
            readonly limit: 'file' | 'project' | 'total';
          };
    };

    // Forgets a retired widget for good, with every revision, its files and its instances. Past messages stay. It can't be undone, so to put a widget out of the way, use screens_retire.
    // effects: screens.forget-widget
    readonly 'screens.forget-widget': {
      readonly input: {
        // field: id of screens.widget
        readonly widgetID: string;
        readonly name: string;
        readonly instanceIDs: readonly string[];
      };
      readonly output: null;
      readonly refusal:
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'list-changed';
          }
        | {
            readonly kind: 'in-use';
            readonly places: readonly string[];
          };
    };

    // Returns every screen: the wall screens of {{ owner.name }} and every browser that is signed in to nixie, with whether each is on and online, its size and what it shows. Call it first to pick a screen. sentLastMessage marks the browser that wrote last, and isOnCall the one that carries a live call. For the instance in one region, use screens_read, and for the saved layouts, screens_list_layouts. To see a screen as a picture, use screens_preview. The size and what it shows are null while a screen is offline.
    // effects: screens.list
    readonly 'screens.list': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: readonly {
        // field: id of screens.screen
        readonly screenID: string;

        // field: outside-text
        readonly name: string;
        readonly kind: 'screen' | 'browser';
        readonly isSignedIn: boolean;
        readonly sessionID: string | null;
        readonly isOn: boolean;
        readonly isOnline: boolean;
        readonly offlineSince: number | null;
        readonly sentLastMessage: boolean;
        readonly isOnCall: boolean;
        readonly size: {
          readonly width: number;
          readonly height: number;
          readonly pixelRatio: number;
        } | null;
        readonly showing:
          | {
              readonly kind: 'show';
              readonly fileID: string | null;
              readonly until: number | null;
            }
          | {
              readonly kind: 'layout';
            }
          | {
              readonly kind: 'idle';
            }
          | null;
        readonly layout: {
          readonly columns: readonly string[];
          readonly rows: readonly string[];
          readonly regions: readonly {
            readonly region: string;
            readonly column: number;
            readonly row: number;
            readonly columnSpan: number;
            readonly rowSpan: number;
            readonly background: string | null;
            readonly until: number | null;
            readonly packages: readonly string[];
            readonly fetches: readonly string[];
          }[];
        } | null;
      }[];
      readonly refusal: never;
    };

    // Returns the layouts saved for one screen, each with its name and the time it was saved. Use it to find the layoutID for screens_restore_layout or screens_remove_layout. It leaves out the layout that the screen holds now, which screens_list shows.
    // effects: screens.list-layouts
    readonly 'screens.list-layouts': {
      readonly input: {
        // field: id of screens.screen
        readonly screenID: string;
      };
      readonly output: readonly {
        // field: id of screens.layout
        readonly layoutID: string;

        // field: model-text
        readonly name: string;

        // field: time
        readonly savedAt: number;
      }[];
      readonly refusal: {
        readonly kind: 'no-screen';
      };
    };

    // Returns every widget, with its newest and its published revision, its instances and their inputs. placements gives the screen and the region of each place an instance has. layout is null for a place on the screen itself, and the name of the saved layout for a place in one. Use it to find a widgetID or an instanceID. To read the files of a widget, use screens_read_widget.
    // effects: screens.list-widgets
    readonly 'screens.list-widgets': {
      readonly input: {
        readonly includeRetired?: boolean;
      };
      readonly output: readonly {
        // field: id of screens.widget
        readonly widgetID: string;

        // field: model-text
        readonly name: string;
        readonly description: string | null;
        readonly revision: number;
        readonly publishedRevision: number | null;
        readonly isRetired: boolean;
        readonly instances: readonly {
          // field: id of screens.instance
          readonly instanceID: string;

          // field: model-text
          readonly name: string;
          readonly inputs: Readonly<Record<string, unknown>>;
          readonly isRetired: boolean;
          readonly placements: readonly {
            // field: id of screens.screen
            readonly screenID: string;
            readonly region: string;
            readonly layout: string | null;
          }[];
        }[];
      }[];
      readonly refusal: never;
    };

    // Puts one instance of a widget into a region of a screen, or empties the region. Use it once screens_set_layout has made the region and screens_add_instance the instance. To cover the whole screen for a while, use screens_show. The page shows the published revision, and a later publish changes it there too. A screen that is offline shows the change when it reconnects. A switched-off screen refuses the change. It doesn't notify {{ owner.name }}, who may not be looking at the screen.
    // effects: screens.place
    readonly 'screens.place': {
      readonly input: {
        // field: id of screens.screen
        readonly screenID: string;
        readonly region: string;
        readonly instanceID: string | null;
        readonly minutes?: number;
        readonly atEnd?: 'blank' | 'previous';
      };
      readonly output: null;
      readonly refusal:
        | {
            readonly kind: 'no-screen';
          }
        | {
            readonly kind: 'screen-off';
          }
        | {
            readonly kind: 'no-region';
            readonly regions: readonly string[];
          }
        | {
            readonly kind: 'no-instance';
          }
        | {
            readonly kind: 'retired';
          }
        | {
            readonly kind: 'has-secret';
            readonly site: string;
          };
    };

    // Draws a picture of a screen at its size, from what it shows now, and returns the picture as a file with the last 20 errors of the page in each region, and the time of each. Use it after screens_place or screens_set_layout to check how the whole screen looks. To see one widget that is on no screen, use screens_preview_widget. The picture is drawn fresh, so it leaves out what somebody did on the page, such as an open menu. An offline screen gives its errors and no picture. It refuses a screen that is off.
    // effects: screens.preview
    readonly 'screens.preview': {
      readonly input: {
        // field: id of screens.screen
        readonly screenID: string;
        readonly save?: boolean;
      };
      readonly output: {
        readonly picture: string | null;
        readonly reason: string | null;
        readonly width: number | null;
        readonly height: number | null;
        readonly pixelRatio: number | null;
        readonly errors: readonly {
          readonly region: string | null;

          // field: time
          readonly atMs: number;

          // field: outside-text
          readonly message: string;
        }[];
        readonly imageID: string | null;
      };
      readonly refusal:
        | {
            readonly kind: 'no-screen';
          }
        | {
            readonly kind: 'screen-off';
          }
        | {
            readonly kind: 'images-off';
          };
    };

    // Draws a picture of one widget, published or not, and returns it as a file with everything that is wrong with the page. Give a widgetID with inputs to try, or an instanceID to use its own. Use it before screens_publish_widget. To see a whole screen, use screens_preview. It fetches nothing, so nixie.data answers with an error in it.
    // effects: screens.preview-widget
    readonly 'screens.preview-widget': {
      readonly input: {
        // field: id of screens.widget
        readonly widgetID?: string;

        // field: id of screens.instance
        readonly instanceID?: string;
        readonly revision?: number;
        readonly inputs?: Readonly<Record<string, unknown>>;
        readonly width?: number;
        readonly height?: number;
        readonly theme?: 'light' | 'dark';
      };
      readonly output: {
        readonly picture: string | null;
        readonly reason: string | null;
        readonly width: number | null;
        readonly height: number | null;
        readonly pixelRatio: number | null;
        readonly errors: readonly {
          readonly region: string | null;

          // field: time
          readonly atMs: number;

          // field: outside-text
          readonly message: string;
        }[];
      };
      readonly refusal:
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'inputs-do-not-fit';
            readonly instances: readonly {
              readonly name: string;
              readonly problems: readonly string[];
            }[];
          };
    };

    // Puts one revision of a widget on every screen that shows the widget, at once, and returns the instances and the screens it changed. Use it once a preview looks right. It changes no screen when the inputs of one instance no longer fit, or when the page names a file that the widget lacks. To put an instance on a screen first, use screens_add_instance and screens_place.
    // effects: screens.publish-widget
    readonly 'screens.publish-widget': {
      readonly input: {
        // field: id of screens.widget
        readonly widgetID: string;
        readonly revision: number;
      };
      readonly output: {
        readonly instanceIDs: readonly string[];
        readonly screenIDs: readonly string[];
      };
      readonly refusal:
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'retired';
          }
        | {
            readonly kind: 'has-secret';
            readonly site: string;
          }
        | {
            readonly kind: 'bad-widget';
            readonly problems: readonly string[];
          }
        | {
            readonly kind: 'inputs-do-not-fit';
            readonly instances: readonly {
              readonly name: string;
              readonly problems: readonly string[];
            }[];
          };
    };

    // Reads which instance of a widget one region of a screen shows, offline too. It is null for a blank region. For the inputs and the errors of the instance, use screens_read_widget.
    // effects: screens.read
    readonly 'screens.read': {
      readonly input: {
        // field: id of screens.screen
        readonly screenID: string;
        readonly region: string;
      };
      readonly output: {
        readonly instanceID: string | null;
      };
      readonly refusal:
        | {
            readonly kind: 'no-screen';
          }
        | {
            readonly kind: 'no-region';
            readonly regions: readonly string[];
          };
    };

    // Reads a widget. Give a widgetID for its manifest and its list of files, with path for the text of one, or with history for its revisions. Give an instanceID for its inputs, its open pages and the last errors of its published revision. Each open page has its screen, its region, its revision, the inputs that it last received, its handlers and the time when it last reported. Each error has its screen, its region and its time. A revision of null, or null in place of the inputs, means that nixie does not know them yet. Use it before screens_edit_widget, which needs the newest revision, and after a publish, to see whether the page works.
    // effects: screens.read-widget
    readonly 'screens.read-widget': {
      readonly input: {
        // field: id of screens.widget
        readonly widgetID?: string;
        readonly revision?: number;
        readonly path?: string;
        readonly history?: true;

        // field: id of screens.instance
        readonly instanceID?: string;
      };
      readonly output:
        | {
            readonly kind: 'files';

            // field: model-text
            readonly name: string;
            readonly revision: number;
            readonly manifest: {
              readonly description?: string;
              readonly entry?: string;
              readonly inputs?: Readonly<Record<string, unknown>>;
              readonly events?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
              readonly packages?: readonly string[];
              readonly images?: readonly string[];
              readonly sources?: readonly {
                readonly url: string;
                readonly within?: string;
                readonly refreshMinutes?: number;
              }[];
            };
            readonly files: readonly {
              readonly path: string;
              readonly mediaType: string;
              readonly bytes: number;
            }[];
          }
        | {
            readonly kind: 'file';
            readonly path: string;
            readonly revision: number;
            readonly text: string | null;
            readonly copiedText: string | null;
          }
        | {
            readonly kind: 'history';
            readonly revisions: readonly {
              readonly revision: number;

              // field: time
              readonly atMs: number;
              readonly isPublished: boolean;
            }[];
          }
        | {
            readonly kind: 'instance';

            // field: model-text
            readonly name: string;
            readonly inputs: Readonly<Record<string, unknown>>;
            readonly pages: readonly {
              // field: id of screens.screen
              readonly screenID: string;
              readonly region: string;

              // field: time
              readonly reportedAtMs: number;
              readonly isCurrent: boolean;
              readonly revision: number | null;
              readonly inputs: unknown;
              readonly handlers: readonly string[];
            }[];
            readonly errors: readonly {
              // field: id of screens.screen
              readonly screenID: string;
              readonly region: string;

              // field: time
              readonly atMs: number;

              // field: outside-text
              readonly message: string;
            }[];
          };
      readonly refusal: {
        readonly kind: 'missing';
      };
    };

    // Takes a screen whose sign-in has ended off the list, with its saved layouts. The widgets stay. Sign out a screen that is still signed in instead.
    // effects: screens.remove
    readonly 'screens.remove': {
      readonly input: {
        // field: id of screens.screen
        readonly screenID: string;
      };
      readonly output: null;
      readonly refusal:
        | {
            readonly kind: 'no-screen';
          }
        | {
            readonly kind: 'signed-in';
          };
    };

    // Deletes a saved layout. The widgets in it stay, and so does what the screen shows now.
    // effects: screens.remove-layout
    readonly 'screens.remove-layout': {
      readonly input: {
        // field: id of screens.layout
        readonly layoutID: string;
      };
      readonly output: null;
      readonly refusal: {
        readonly kind: 'missing';
      };
    };

    // Brings back a retired widget, or one retired instance with its old inputs or new ones. Put the instance on a screen again with screens_place. For a saved layout, use screens_restore_layout, and for an older revision of a widget, screens_write_widget with from.
    // effects: screens.restore
    readonly 'screens.restore': {
      readonly input: {
        // field: id of screens.widget
        readonly widgetID?: string;

        // field: id of screens.instance
        readonly instanceID?: string;
        readonly inputs?: Readonly<Record<string, unknown>>;
      };
      readonly output: null;
      readonly refusal:
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'retired';
          }
        | {
            readonly kind: 'name-taken';
            readonly name: string;
          }
        | {
            readonly kind: 'inputs-do-not-fit';
            readonly instances: readonly {
              readonly name: string;
              readonly problems: readonly string[];
            }[];
          };
    };

    // Puts a saved layout back on the screen it was saved on, and returns the regions that came back blank. A region is blank when its widget or its instance was retired or forgotten, or its minutes ran out. Each page shows its inputs and its published revision of today. A screen that is offline shows the change when it reconnects. A switched-off screen refuses the change.
    // effects: screens.restore-layout
    readonly 'screens.restore-layout': {
      readonly input: {
        // field: id of screens.screen
        readonly screenID: string;

        // field: id of screens.layout
        readonly layoutID: string;
      };
      readonly output: {
        readonly emptied: readonly string[];
      };
      readonly refusal:
        | {
            readonly kind: 'no-screen';
          }
        | {
            readonly kind: 'screen-off';
          }
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'has-secret';
            readonly site: string;
          };
    };

    // Puts a widget or one instance out of the way. Use it for one that no screen should show again. Retire each instance of a widget before the widget. It refuses an instance that a screen or a saved layout still holds, and says where. Everything of it stays, and screens_restore brings it back.
    // effects: screens.retire
    readonly 'screens.retire': {
      readonly input: {
        // field: id of screens.widget
        readonly widgetID?: string;

        // field: id of screens.instance
        readonly instanceID?: string;
      };
      readonly output: null;
      readonly refusal:
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'in-use';
            readonly places: readonly string[];
          };
    };

    // Saves the layout of a screen under a name, with the instance in each region, and returns its layoutID. Use it before you change a layout that should come back. The same name on the same screen replaces the one before. Put it back with screens_restore_layout. It keeps no copy of the widgets, so a restore shows them as they are then.
    // effects: screens.save-layout
    readonly 'screens.save-layout': {
      readonly input: {
        // field: id of screens.screen
        readonly screenID: string;
        readonly name: string;
      };
      readonly output: {
        // field: id of screens.layout
        readonly layoutID: string;
      };
      readonly refusal:
        | {
            readonly kind: 'no-screen';
          }
        | {
            readonly kind: 'no-layout';
          };
    };

    // Sends one message to each open page of an instance, and returns how many were open. Use it for something that happens once, such as a flash. For something that should last, use screens_set_inputs. A page that is not open never hears it, and the count doesn't confirm that a page did anything with it.
    // effects: screens.send-to-page
    readonly 'screens.send-to-page': {
      readonly input: {
        // field: id of screens.instance
        readonly instanceID: string;
        readonly data: unknown;
      };
      readonly output: {
        readonly sent: number;
      };
      readonly refusal: {
        readonly kind: 'no-instance';
      };
    };

    // Sets what a screen shows while no show covers it and no region of its layout has a widget or a background. Use it for something that should stay up, such as a picture. To show something for a while, use screens_show. It works on a screen that is offline or off too.
    // effects: screens.set-idle
    readonly 'screens.set-idle': {
      readonly input: {
        // field: id of screens.screen
        readonly screenID: string;
        readonly blocks: readonly (
          | {
              readonly markdown: string;
            }
          | {
              // field: file
              readonly fileID: string;
              readonly fit?: 'whole' | 'fill';
            }
        )[];
      };
      readonly output: null;
      readonly refusal:
        | {
            readonly kind: 'no-screen';
          }
        | {
            readonly kind: 'no-picture';
            readonly fileID: string;
          };
    };

    // Changes the inputs or the name of one instance, on every screen that shows it, at once. It returns how many open pages have it as mounted, and how many of them handle a change of inputs as listening. A page that doesn't handle one goes on showing the old inputs until it loads again. To change what the page itself does, use screens_edit_widget. To send it something that is not kept, use screens_send_to_page. Neither count confirms that a page took the change in.
    // effects: screens.set-inputs
    readonly 'screens.set-inputs': {
      readonly input: {
        // field: id of screens.instance
        readonly instanceID: string;
        readonly name?: string;
        readonly merge?: Readonly<Record<string, unknown>>;
        readonly replace?: Readonly<Record<string, unknown>>;
      };
      readonly output: {
        readonly mounted: number;
        readonly listening: number;
      };
      readonly refusal:
        | {
            readonly kind: 'no-instance';
          }
        | {
            readonly kind: 'retired';
          }
        | {
            readonly kind: 'name-taken';
            readonly name: string;
          }
        | {
            readonly kind: 'inputs-do-not-fit';
            readonly instances: readonly {
              readonly name: string;
              readonly problems: readonly string[];
            }[];
          };
    };

    // Splits a screen into regions, and returns the names of those that it emptied. A region whose name stays keeps what it shows. Put something into a region with screens_place, and keep a whole layout with screens_save_layout. The screen shows its idle scene until a region has a widget or a background. A screen that is offline shows the change when it reconnects. A switched-off screen refuses the change. It doesn't notify {{ owner.name }}, who may not be looking at the screen.
    // effects: screens.set-layout
    readonly 'screens.set-layout': {
      readonly input: {
        // field: id of screens.screen
        readonly screenID: string;
        readonly columns?: readonly string[];
        readonly rows?: readonly string[];
        readonly regions?: readonly {
          readonly region: string;
          readonly column: number;
          readonly row: number;
          readonly columnSpan?: number;
          readonly rowSpan?: number;
          readonly background?: string;
        }[];
        readonly clear?: true;
      };
      readonly output: {
        readonly emptied: readonly string[];
      };
      readonly refusal:
        | {
            readonly kind: 'no-screen';
          }
        | {
            readonly kind: 'screen-off';
          }
        | {
            readonly kind: 'bad-grid';
            readonly reason: string;
          };
    };

    // Covers a whole screen with one text or one picture, and brings back what was there when its minutes are over. Use it for something to see now. To fill one part of a screen, use screens_place, and for what an empty screen shows, use screens_set_idle. An offline screen shows it once it is back, and its minutes start then. It refuses a screen that is off, which only somebody at the screen can switch on. It doesn't notify {{ owner.name }}, who may not be looking at the screen.
    // effects: screens.show
    readonly 'screens.show': {
      readonly input: {
        // field: id of screens.screen
        readonly screenID: string;
        readonly markdown?: string;

        // field: file
        readonly fileID?: string;
        readonly fit?: 'whole' | 'fill';
        readonly minutes?: number;
      };
      readonly output: {
        readonly isWaiting: boolean;
      };
      readonly refusal:
        | {
            readonly kind: 'no-screen';
          }
        | {
            readonly kind: 'screen-off';
          }
        | {
            readonly kind: 'no-picture';
            readonly fileID: string;
          };
    };

    // Switches a screen on or off and returns its new state. Use screens_list to pick a screen. Without a browser session, give the screen ID.
    // effects: screens.switch
    readonly 'screens.switch': {
      readonly input: {
        // field: id of screens.screen
        readonly screenID?: string;
        readonly isOn: boolean;
      };
      readonly output: {
        readonly isOn: boolean;
      };
      readonly refusal: {
        readonly kind: 'no-screen';
      };
    };

    // Passes on what a page on the screen of this session sent.
    // effects: screens.tap
    readonly 'screens.tap': {
      readonly input: {
        readonly shownID: string;
        readonly region: string;
        readonly name: string;
        readonly data?: unknown;
        readonly wantsWake: boolean;
      };
      readonly output: {
        readonly hasWoken: boolean;
      };
      readonly refusal:
        | {
            readonly kind: 'not-shown-now';
          }
        | {
            readonly kind: 'too-many';
          }
        | {
            readonly kind: 'not-declared';
            readonly problems: readonly string[];
          };
    };

    // Follows what the screen of this session shows.
    // effects: screens.view
    readonly 'screens.view': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        // field: id of screens.screen
        readonly screenID: string;
      };
      readonly refusal: never;
    };

    // Writes a widget, a small web page for a region of a screen, and returns its widgetID and revision. Use it for a new widget, or to replace every file of one. To change part of one, use screens_edit_widget. Nothing shows until you publish the revision with screens_publish_widget. A widget has up to 128 files and 8 MiB.
    // effects: screens.write-widget
    readonly 'screens.write-widget': {
      readonly input: {
        // field: id of screens.widget
        readonly widgetID?: string;
        readonly revision?: number;
        readonly from?: number;
        readonly name?: string;
        readonly manifest?: {
          readonly description?: string;
          readonly entry?: string;
          readonly inputs?: Readonly<Record<string, unknown>>;
          readonly events?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
          readonly packages?: readonly string[];
          readonly images?: readonly string[];
          readonly sources?: readonly {
            readonly url: string;
            readonly within?: string;
            readonly refreshMinutes?: number;
          }[];
        };
        readonly put?: readonly {
          readonly path: string;
          readonly text?: string;

          // field: file
          readonly fileID?: string;
          readonly mediaType?: string;
        }[];
      };
      readonly output: {
        // field: id of screens.widget
        readonly widgetID: string;
        readonly revision: number;
      };
      readonly refusal:
        | {
            readonly kind: 'stale';
            readonly revision: number;
          }
        | {
            readonly kind: 'missing';
          }
        | {
            readonly kind: 'name-taken';
            readonly name: string;
          }
        | {
            readonly kind: 'bad-widget';
            readonly problems: readonly string[];
          }
        | {
            readonly kind: 'invalid-path';
            readonly path: string;
          }
        | {
            readonly kind: 'no-file';
            readonly path: string;
          }
        | {
            readonly kind: 'path-taken';
            readonly path: string;
          }
        | {
            readonly kind: 'no-match';
            readonly path: string;
          }
        | {
            readonly kind: 'no-original';
            readonly fileID: string;
          }
        | {
            readonly kind: 'too-large';
            readonly limit: 'file' | 'project' | 'total';
          };
    };

    // Reads how a script that you started with execute stands: whether it still runs or waits, what it returned, and what it did. Use it only to look sooner, because a message comes by itself when the script ends. To end a script early, use execute_stop.
    // effects: scripts.result
    readonly 'scripts.result': {
      readonly input: {
        // field: id of scripts.script
        readonly scriptID: string;
      };
      readonly output: {
        readonly state: 'running' | 'waits' | 'returned' | 'threw' | 'stopped';

        // field: outside-text
        readonly result?: unknown;

        // field: outside-text
        readonly why?: string;
        readonly actions: readonly {
          readonly operation: string;
          readonly became: string;
          readonly times: number;

          // field: outside-text
          readonly why?: string;
        }[];
        readonly pictures: readonly {
          // field: file
          readonly fileID: string;
        }[];
      };
      readonly refusal: never;
    };

    // Stops a script that you started with execute. Use it when you no longer need what the script does. What it did stays done, and a question it asked {{ owner.name }} closes. A script that has ended stays as it ended.
    // effects: scripts.stop
    readonly 'scripts.stop': {
      readonly input: {
        // field: id of scripts.script
        readonly scriptID: string;
      };
      readonly output: {
        readonly state: 'returned' | 'threw' | 'stopped';
      };
      readonly refusal: never;
    };

    // Shows one saved secret, by its ref, on the page that asked.
    // effects: secrets.reveal
    readonly 'secrets.reveal': {
      readonly input: {
        readonly ref: string;
      };
      readonly output: {
        readonly value: string;
      };
      readonly refusal:
        | {
            readonly kind: 'not-found' | 'locked';
          }
        | {
            readonly kind: 'withheld';
            readonly message: string;
          };
    };

    // Edits one file of a skill and returns the new version. Give changes to replace passages, append to add at the end, or body to replace all the text. To create a skill or replace all its files, use skills_write. Each file can hold up to 1 MiB and the skill up to 10 MiB.
    // effects: skills.edit, skills.write
    readonly 'skills.edit': {
      readonly input: {
        readonly name: string;
        readonly version: string;
        readonly path?: string;
        readonly body?: string;
        readonly changes?: readonly {
          readonly find: string;
          readonly replace: string;
          readonly all?: boolean;
        }[];
        readonly append?: string;
      };
      readonly output: {
        readonly kind: 'applied';
        readonly name: string;
        readonly version: string;
      };
      readonly refusal:
        | {
            readonly kind: 'unchanged';
            readonly name: string;
            readonly version: string;
          }
        | {
            readonly kind: 'stale';
            readonly name: string;
            readonly version: string | null;
          }
        | {
            readonly kind: 'refused';
            readonly problems: readonly string[];
          }
        | {
            readonly kind: 'not-listed';
            readonly skill: string;
          }
        | {
            readonly kind: 'no-match';
            readonly change: number;
          }
        | {
            readonly kind: 'many-matches';
            readonly change: number;
            readonly count: number;
          }
        | {
            readonly kind: 'too-long';
          };
    };

    // Returns every skill, retired ones too, each with its version, its files and whether it is on.
    // effects: skills.list
    readonly 'skills.list': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly skills: readonly {
          readonly skillID: string | null;
          readonly name: string;
          readonly state: 'in-force' | 'retired';
          readonly isOn: boolean;
          readonly description: string;
          readonly version: string;
          readonly number: number | null;
          readonly coveredTools: readonly string[];
          readonly files: readonly string[];
        }[];
      };
      readonly refusal: never;
    };

    // Lists the versions of skills that the assistant saved with no question to you, newest first, each with whether it is still in force.
    // effects: skills.notices
    readonly 'skills.notices': {
      readonly input: {
        readonly limit?: number;
      };
      readonly output: readonly {
        readonly changeID: string;
        readonly actionID: string;
        readonly skillID: string;
        readonly name: string;

        // field: time
        readonly atMs: number;
        readonly version: string;
        readonly number: number;
        readonly isNew: boolean;
        readonly isInForce: boolean;
      }[];
      readonly refusal: never;
    };

    // Opens a skill at any version, with its files and its history.
    // effects: skills.open
    readonly 'skills.open': {
      readonly input: {
        // field: id of skills.skill
        readonly skillID?: string;
        readonly version?: number;
        readonly name?: string;
      };
      readonly output: {
        readonly skillID: string | null;
        readonly name: string;
        readonly state: 'in-force' | 'retired';
        readonly isOn: boolean;
        readonly description: string;
        readonly version: string;
        readonly number: number | null;
        readonly coveredTools: readonly string[];
        readonly files: readonly string[];
        readonly contents: readonly {
          readonly path: string;
          readonly text: string;
        }[];
        readonly history: readonly {
          readonly changeID: string;
          readonly kind: 'write' | 'edit' | 'retire' | 'restore';
          readonly version: number;

          // field: time
          readonly atMs: number;
          readonly actorID: string;
        }[];
      };
      readonly refusal: {
        readonly kind: 'not-found';
      };
    };

    // Reads a skill on your list, and returns its version with its instructions and the names of its other files, or one of those files. Use it before you start work that matches a skill's description, and follow what it says. A skill grants nothing, so each action it describes is an ordinary tool call.
    // effects: skills.read
    readonly 'skills.read': {
      readonly input: {
        readonly name: string;
        readonly path?: string;
      };
      readonly output:
        | {
            readonly kind: 'skill';
            readonly skill: string;
            readonly version: string;
            readonly text: string;
            readonly files: readonly string[];
          }
        | {
            readonly kind: 'file';
            readonly skill: string;
            readonly version: string;
            readonly path: string;
            readonly text: string;
          }
        | {
            readonly kind: 'not-listed';
            readonly skill: string;
          }
        | {
            readonly kind: 'no-file';
            readonly skill: string;
            readonly path: string;
          };
      readonly refusal: never;
    };

    // Restores a retired skill, whoever retired it.
    // effects: skills.restore, skills.write
    readonly 'skills.restore': {
      readonly input: {
        readonly name: string;
      };
      readonly output: {
        readonly name: string;
        readonly retired: boolean;
      };
      readonly refusal:
        | {
            readonly kind: 'refused';
            readonly reason: string;
          }
        | {
            readonly kind: 'not-listed';
            readonly skill: string;
          };
    };

    // Retires a skill, whoever wrote it. Every version stays, and skills_restore brings it back.
    // effects: skills.retire, skills.write
    readonly 'skills.retire': {
      readonly input: {
        readonly name: string;
        readonly changeID?: string;
      };
      readonly output: {
        readonly name: string;
        readonly retired: boolean;
      };
      readonly refusal:
        | {
            readonly kind: 'refused';
            readonly reason: string;
          }
        | {
            readonly kind: 'not-listed';
            readonly skill: string;
          };
    };

    // Switches a skill on or off for the conversation.
    // effects: skills.switch
    readonly 'skills.switch': {
      readonly input: {
        readonly name: string;
        readonly isOn: boolean;
      };
      readonly output: {
        readonly isOn: boolean;
      };
      readonly refusal: {
        readonly kind: 'not-found';
      };
    };

    // Creates a skill, or replaces one with all its files, and returns its version. Use it to save steps that work for a recurring job. To change one file, use skills_edit. Each file can hold up to 1 MiB and the whole skill up to 10 MiB.
    // effects: skills.write
    readonly 'skills.write': {
      readonly input: {
        readonly name: string;
        readonly version?: string;
        readonly changeID?: string;
        readonly files: readonly {
          readonly path: string;
          readonly text: string;
        }[];
      };
      readonly output: {
        readonly kind: 'applied';
        readonly name: string;
        readonly version: string;
      };
      readonly refusal:
        | {
            readonly kind: 'unchanged';
            readonly name: string;
            readonly version: string;
          }
        | {
            readonly kind: 'stale';
            readonly name: string;
            readonly version: string | null;
          }
        | {
            readonly kind: 'refused';
            readonly problems: readonly string[];
          }
        | {
            readonly kind: 'not-listed';
            readonly skill: string;
          };
    };

    // Lists the newest 200 charges of a paid tool in the day, week or month that runs now, oldest first.
    // effects: spending.list-charges
    readonly 'spending.list-charges': {
      readonly input: {
        readonly tool: string;
        readonly period: 'day' | 'week' | 'month';
      };
      readonly output: {
        readonly charges: readonly {
          readonly key: string;
          readonly dollars: number | null;

          // field: time
          readonly atMs: number;
          readonly isCredited: boolean;
        }[];
        readonly isCut: boolean;
      };
      readonly refusal: {
        readonly kind: 'no-tool';
        readonly tool: string;
        readonly tools: readonly string[];
      };
    };

    // Reads what each paid tool cost today, this week and this month, and what each model cost today and this month, in dollars.
    // effects: spending.read
    readonly 'spending.read': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly day: string;
        readonly dayEndsInMs: number;
        readonly tools: readonly {
          readonly tool: string;
          readonly label: string;
          readonly used: {
            readonly day: number;
            readonly week: number;
            readonly month: number;
          };
          readonly unpriced: {
            readonly day: number;
            readonly week: number;
            readonly month: number;
          };
        }[];
        readonly models: readonly {
          readonly provider: string;
          readonly model: string;
          readonly today: number;
          readonly thisMonth: number;
          readonly unpricedToday: number;
          readonly unpricedThisMonth: number;
        }[];
        readonly shown: {
          readonly currency: string;
          readonly rate: {
            readonly dollars: string;
            readonly date: string;
          } | null;
        } | null;
        readonly issues: readonly string[];
      };
      readonly refusal: never;
    };

    // Changes a task that has not ended, and keeps its ID, its thread and all that you leave out. Use it to give a task a new brief, another time or trigger, other tools, or another way to report. {{ owner.name }} gets a notice with Undo for changes to scheduled tasks. An ongoing task gets a new brief as a message and works by it from then on. A task that starts fresh each time works by it from its next start. When the result lists rule changes, nixie shows {{ owner.name }} one card for all of them, so don't ask for them yourself. The task goes on meanwhile. To give a task one more piece of work, use tasks_message.
    // effects: tasks.change, tasks.give-own-note
    readonly 'tasks.change': {
      readonly input: {
        // field: id of tasks.task
        readonly taskID: string;
        readonly brief?: string;
        readonly when?: {
          readonly on: string;
          readonly match: unknown;
        } | null;
        readonly actions?: readonly string[] | null;
        readonly places?: readonly string[];
        readonly context?: {
          readonly persona?: boolean;
          readonly memory?: boolean;
        };
        readonly report?: 'wake' | 'next-turn' | 'none';
        readonly model?: string | null;
        readonly skills?: readonly string[];
        readonly accounts?: readonly string[];
        readonly ownNotes?: boolean;
      };
      readonly output: {
        readonly kind: 'changed';
        readonly firstAtMs: number | null;
        readonly rules: {
          readonly changes: readonly string[];
          readonly mayStillAsk: readonly string[];
          readonly refused: readonly string[];
          readonly refusedPlaces: readonly string[];
          readonly elsewhere: string;
        } | null;
      };
      readonly refusal:
        | {
            readonly kind: 'unknown-tools';
            readonly unknown: readonly string[];
            readonly available: readonly string[];
            readonly sentence: string;
          }
        | {
            readonly kind: 'memory-tools';
            readonly tools: readonly string[];
            readonly sentence: string;
          }
        | {
            readonly kind: 'skill-tools';
            readonly tools: readonly string[];
            readonly sentence: string;
          }
        | {
            readonly kind: 'unknown-model';
            readonly models: readonly {
              readonly name: string;
              readonly about: string;
            }[];
          }
        | {
            readonly kind: 'unknown-skills';
            readonly unknown: readonly string[];
            readonly skills: readonly string[];
          }
        | {
            readonly kind: 'unknown-accounts';
            readonly unknown: readonly string[];
            readonly accounts: readonly string[];
          }
        | {
            readonly kind: 'own-notes-need-a-trigger';
          }
        | {
            readonly kind: 'wait-refused';
            readonly sentence: string;
          }
        | {
            readonly kind: 'not-found';
          }
        | {
            readonly kind: 'ended';
            readonly state: 'done' | 'failed' | 'stopped' | 'ended' | 'skipped';
          }
        | {
            readonly kind: 'version-forgotten';
          }
        | {
            readonly kind: 'nothing-to-change';
          }
        | {
            readonly kind: 'would-never-start';
          }
        | {
            readonly kind: 'no-next-start';
          };
    };

    // Creates a task that works on its own from your brief, and returns its taskID. The report includes the task ID and goes to whoever started the task, unless report is none. If the task that started it has ended, the report stays on its own page. Use it for work that needs its own context or can run in the background, such as research, and for work that repeats, such as a weekly summary. When an open task may already cover the work, check tasks_list and send the work to it with tasks_message. When you schedule a task, {{ owner.name }} gets a notice with Undo. When the result lists rule changes, nixie shows {{ owner.name }} one card for all of them, so don't ask for them yourself. The task goes on meanwhile. With the same name and brief as an open task, you can set its trigger again by passing when. Without when, the repeat is refused. Use tasks_change for other changes. You can reuse the name once the task ends.
    // effects: tasks.create, tasks.change, tasks.give-own-note
    readonly 'tasks.create': {
      readonly input: {
        readonly name: string;
        readonly brief: string;
        readonly ongoing?: boolean;

        // field: trigger
        readonly when?: {
          readonly on: string;
          readonly match: unknown;
        };
        readonly actions?: readonly string[];
        readonly places?: readonly string[];
        readonly context?: {
          readonly persona?: boolean;
          readonly memory?: boolean;
        };
        readonly report?: 'wake' | 'next-turn' | 'none';
        readonly model?: string;
        readonly skills?: readonly string[];
        readonly accounts?: readonly string[];
        readonly ownNotes?: true;
      };
      readonly output: {
        readonly kind: 'created';

        // field: id of tasks.task
        readonly taskID: string;
        readonly isRepeat: boolean;
        readonly sentence?: string;
        readonly tools: readonly string[];
        readonly firstAtMs: number | null;
        readonly rules: {
          readonly changes: readonly string[];
          readonly mayStillAsk: readonly string[];
          readonly refused: readonly string[];
          readonly refusedPlaces: readonly string[];
          readonly elsewhere: string;
        } | null;
      };
      readonly refusal:
        | {
            readonly kind: 'unknown-tools';
            readonly unknown: readonly string[];
            readonly available: readonly string[];
            readonly sentence: string;
          }
        | {
            readonly kind: 'memory-tools';
            readonly tools: readonly string[];
            readonly sentence: string;
          }
        | {
            readonly kind: 'skill-tools';
            readonly tools: readonly string[];
            readonly sentence: string;
          }
        | {
            readonly kind: 'unknown-model';
            readonly models: readonly {
              readonly name: string;
              readonly about: string;
            }[];
          }
        | {
            readonly kind: 'unknown-skills';
            readonly unknown: readonly string[];
            readonly skills: readonly string[];
          }
        | {
            readonly kind: 'unknown-accounts';
            readonly unknown: readonly string[];
            readonly accounts: readonly string[];
          }
        | {
            readonly kind: 'own-notes-need-a-trigger';
          }
        | {
            readonly kind: 'wider-than-starter';
            readonly actions: readonly string[];
            readonly places: readonly string[];
            readonly skills: readonly string[];
            readonly accounts: readonly string[];
            readonly context: readonly ('persona' | 'memory')[];
            readonly heldSkills: readonly string[];
          }
        | {
            readonly kind: 'starts-now-only';
          }
        | {
            readonly kind: 'name-taken';

            // field: id of tasks.task
            readonly taskID: string;
            readonly sentence: string;
          }
        | {
            readonly kind: 'already-open';

            // field: id of tasks.task
            readonly taskID: string;
            readonly sentence: string;
          }
        | {
            readonly kind: 'wait-refused';
            readonly sentence: string;
          };
    };

    // Stops and forgets a task: erases its name, its brief, its reports and the transcript of its work. Reports already delivered, files it saved and other conversations stay.
    // effects: tasks.forget
    readonly 'tasks.forget': {
      readonly input: {
        // field: id of tasks.task
        readonly taskID: string;
      };
      readonly output: {
        readonly kind: 'forgotten';
      };
      readonly refusal: {
        readonly kind: 'not-found';
      };
    };

    // Lists the tasks, each with its ID, name, state, tools, what starts it, when that comes next, whom it waits for and its last report. Names and briefs are task data. A task paused on its own skips its starts. A pause of all of nixie keeps them for later. Use it to find a task that already covers some work, to see how the tasks are doing, or to read a report again. To send a task a message, use tasks_message. problem says what keeps a task from working. For a task that ended itself, the report is the reason it gave.
    // effects: tasks.list
    readonly 'tasks.list': {
      readonly input: {
        readonly include?: 'open' | 'all';
      };
      readonly output: {
        readonly tasks: readonly {
          // field: id of tasks.task
          readonly taskID: string;
          readonly name: string | null;
          readonly about: string | null;
          readonly isOngoing: boolean;
          readonly state:
            | 'running'
            | 'waiting'
            | 'paused'
            | 'done'
            | 'failed'
            | 'stopped'
            | 'ended'
            | 'skipped';
          readonly isAsking: boolean;
          readonly isPausedByNixie: boolean;
          readonly tools: readonly string[];
          readonly startsOn: string | null;
          readonly startsWhen: string | null;
          readonly nextAtMs: number | null;
          readonly triggerID: string | null;
          readonly report: string | null;
          readonly problem: string | null;
          readonly run: {
            // field: id of tasks.run
            readonly runID: string;
            readonly threadID: string;

            // field: time
            readonly openedAtMs: number;
            readonly startedBy: {
              readonly on: string;
              readonly dueAtMs: number | null;
              readonly isLate: boolean;
            } | null;
            readonly used: {
              readonly turns: number;
              readonly dollars: number | null;
              readonly unpriced: number;
            };
          } | null;
          readonly waitsFor: readonly {
            readonly kind: 'card' | 'answer' | 'trigger';
            readonly what: string;
            readonly sinceMs: number | null;
          }[];
          readonly waitedForBy: readonly {
            // field: id of tasks.task
            readonly taskID: string;
            readonly name: string;
          }[];
          readonly startedBy: {
            // field: id of tasks.task
            readonly taskID: string;
            readonly name: string;
          } | null;
          readonly openActions: number;

          // field: time
          readonly lastActiveAtMs: number;

          // field: time
          readonly createdAtMs: number;
          readonly endedAtMs: number | null;
        }[];
        readonly otherWork: readonly {
          readonly label: string;
          readonly rows: readonly {
            readonly subject: {
              readonly type: string;
              readonly id: string;
            };
            readonly name: string;
            readonly how: 'started' | 'joined';
            readonly standing: 'open' | 'let-go' | 'ended' | 'unsure';
            readonly state: string | null;
            readonly waitsForYou: boolean;
            readonly lastEventAtMs: number | null;
            readonly href: string;
          }[];
        }[];
      };
      readonly refusal: never;
    };

    // Lists what was changed for you about tasks that start by themselves, newest first, each with whether it can be undone.
    // effects: tasks.notices
    readonly 'tasks.notices': {
      readonly input: {
        readonly limit?: number;
      };
      readonly output: {
        readonly notices: readonly {
          readonly changeID: string;

          // field: id of tasks.task
          readonly taskID: string;
          readonly name: string | null;
          readonly isUnreadable: boolean;
          readonly isOngoing: boolean;

          // field: time
          readonly atMs: number;
          readonly kind: 'scheduled' | 'changed' | 'removed';
          readonly startsWhen: string | null;
          readonly nextAtMs: number | null;
          readonly undo: 'available' | 'undone' | 'changed-since';
        }[];
      };
      readonly refusal: never;
    };

    // Posts a message to a task.
    // effects: tasks.post
    readonly 'tasks.post': {
      readonly input: {
        // field: id of tasks.task
        readonly to: string;
        readonly text: string;
        readonly wake?: boolean;
        readonly zone?: string;
      };
      readonly output: {
        readonly kind: 'sent';
        readonly messageID: string;
        readonly woke: boolean;
        readonly note: string | null;
      };
      readonly refusal: {
        readonly kind: 'self' | 'not-found' | 'ended' | 'resting' | 'sender-ended';
        readonly sentence: string;
      };
    };

    // Reads one task in full: its whole brief, what starts it, its tools, places, skills, model and accounts, how it reports, what it waits for, the last times that came late or were skipped, and the messages its next start will read. Use it before you change a task, or to say what a task does. For its past runs and their reports, use tasks_runs.
    // effects: tasks.read
    readonly 'tasks.read': {
      readonly input: {
        // field: id of tasks.task
        readonly taskID: string;
      };
      readonly output: {
        // field: id of tasks.task
        readonly taskID: string;
        readonly name: string | null;
        readonly about: string | null;
        readonly isOngoing: boolean;
        readonly state:
          | 'running'
          | 'waiting'
          | 'paused'
          | 'done'
          | 'failed'
          | 'stopped'
          | 'ended'
          | 'skipped';
        readonly isAsking: boolean;
        readonly isPausedByNixie: boolean;
        readonly tools: readonly string[];
        readonly startsOn: string | null;
        readonly startsWhen: string | null;
        readonly nextAtMs: number | null;
        readonly triggerID: string | null;
        readonly report: string | null;
        readonly problem: string | null;
        readonly run: {
          // field: id of tasks.run
          readonly runID: string;
          readonly threadID: string;

          // field: time
          readonly openedAtMs: number;
          readonly startedBy: {
            readonly on: string;
            readonly dueAtMs: number | null;
            readonly isLate: boolean;
          } | null;
          readonly used: {
            readonly turns: number;
            readonly dollars: number | null;
            readonly unpriced: number;
          };
        } | null;
        readonly waitsFor: readonly {
          readonly kind: 'card' | 'answer' | 'trigger';
          readonly what: string;
          readonly sinceMs: number | null;
        }[];
        readonly waitedForBy: readonly {
          // field: id of tasks.task
          readonly taskID: string;
          readonly name: string;
        }[];
        readonly startedBy: {
          // field: id of tasks.task
          readonly taskID: string;
          readonly name: string;
        } | null;
        readonly openActions: number;

        // field: time
        readonly lastActiveAtMs: number;

        // field: time
        readonly createdAtMs: number;
        readonly endedAtMs: number | null;
        readonly brief: string | null;
        readonly when: {
          readonly on: string;
          readonly match: unknown;
        } | null;
        readonly actions: readonly string[] | null;
        readonly places: readonly string[];
        readonly reports: 'wake' | 'next-turn' | 'none';
        readonly model: string | null;
        readonly skills: readonly string[];
        readonly accounts: readonly string[];
        readonly ownNotes: boolean;
        readonly context: {
          readonly persona: boolean;
          readonly memory: boolean;
        };
        readonly threadID: string | null;
        readonly passed: readonly {
          // field: time
          readonly dueAtMs: number;
          readonly cameAtMs: number | null;
          readonly missed: number;
          readonly reason: string | null;
        }[];
        readonly unread: readonly {
          readonly messageID: string;
          readonly from: 'user' | 'conversation' | 'task';
          readonly taskID: string | null;
          readonly text: string | null;

          // field: time
          readonly atMs: number;
        }[];
      };
      readonly refusal: {
        readonly kind: 'not-found';
      };
    };

    // Returns how many times in a row the conversation and tasks may wake each other. isDamaged says that the number that was set can no longer be read, so the default holds until it is set again.
    // effects: tasks.read-wake-limit
    readonly 'tasks.read-wake-limit': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly times: number;
        readonly isDamaged: boolean;
      };
      readonly refusal: never;
    };

    // Lists the past runs of the tasks, newest first, 50 at a time, each with how it ended, what it used, what started it and the first line of its report. passed lists the times that came late or were skipped, and why, from since on, or from the last 7 days. Use it to answer what a task did, or why it didn't run. Give a runID to read that run's whole report.
    // effects: tasks.runs
    readonly 'tasks.runs': {
      readonly input: {
        // field: id of tasks.task
        readonly taskID?: string;
        readonly outcome?: 'done' | 'failed' | 'stopped';

        // field: time
        readonly since?: number;
        readonly cursor?: string;

        // field: id of tasks.run
        readonly runID?: string;
      };
      readonly output: {
        readonly runs: readonly {
          // field: id of tasks.run
          readonly runID: string;

          // field: id of tasks.task
          readonly taskID: string;
          readonly name: string;
          readonly threadID: string;
          readonly outcome: 'done' | 'failed' | 'stopped';
          readonly failure: string | null;
          readonly turns: number;
          readonly dollars: number | null;
          readonly unpriced: number;
          readonly report: string | null;
          readonly isReportCut: boolean;

          // field: time
          readonly openedAtMs: number;
          readonly endedAtMs: number | null;
          readonly startedBy: {
            readonly on: string;
            readonly dueAtMs: number | null;
            readonly isLate: boolean;
          } | null;
        }[];
        readonly passed: readonly {
          // field: time
          readonly dueAtMs: number;
          readonly cameAtMs: number | null;
          readonly missed: number;
          readonly reason: string | null;

          // field: id of tasks.task
          readonly taskID: string;
          readonly name: string;
        }[];
        readonly cursor: string | null;
      };
      readonly refusal: {
        readonly kind: 'not-found';
      };
    };

    // Sets how many times in a row the conversation and tasks may wake each other.
    // effects: tasks.set-wake-limit
    readonly 'tasks.set-wake-limit': {
      readonly input: {
        readonly times: number;
      };
      readonly output: null;
      readonly refusal: never;
    };

    // Stops a task and cancels its future starts. A run in progress ends as stopped. {{ owner.name }} can undo your stop of a scheduled task from its notice. Use it for a task that is no longer needed, whether it is working, waiting for its next time or resting. A stopped task keeps its record, and tasks_list still shows it with include set to all. It refuses a task that has already ended. A task can stop any other task that rests and has no when.
    // effects: tasks.stop
    readonly 'tasks.stop': {
      readonly input: {
        // field: id of tasks.task
        readonly taskID: string;
      };
      readonly output: {
        readonly kind: 'stopped';
      };
      readonly refusal:
        | {
            readonly kind: 'not-found';
          }
        | {
            readonly kind: 'ended';
            readonly state: 'done' | 'failed' | 'stopped' | 'ended' | 'skipped';
          }
        | {
            readonly kind: 'own-task';
          }
        | {
            readonly kind: 'has-when';
          }
        | {
            readonly kind: 'still-working';
          };
    };

    // Takes back the latest change that was made for you to a task that starts by itself.
    // effects: tasks.undo
    readonly 'tasks.undo': {
      readonly input: {
        readonly changeID: string;
      };
      readonly output: {
        // field: id of tasks.task
        readonly taskID: string;
        readonly rules: {
          readonly changes: readonly string[];
          readonly mayStillAsk: readonly string[];
          readonly refused: readonly string[];
          readonly refusedPlaces: readonly string[];
          readonly elsewhere: string;
        } | null;
      };
      readonly refusal:
        | {
            readonly kind: 'not-found';
          }
        | {
            readonly kind: 'version-forgotten';
          }
        | {
            readonly kind: 'name-taken';

            // field: id of tasks.task
            readonly taskID: string;
            readonly sentence: string;
          }
        | {
            readonly kind: 'wait-refused';
            readonly sentence: string;
          }
        | {
            readonly kind: 'changed-since';
          };
    };

    // Connects nixie's phone number for texts or replaces its provider key. {{ owner.nameAtSentenceStart }} can approve it on a card. A key pasted in chat stays in that transcript.
    // effects: texts.connect
    readonly 'texts.connect': {
      readonly input: {
        readonly number: string;
        readonly accountID: string;
        readonly keyID: string;
        readonly keySecret: string;
      };
      readonly output: {
        readonly number: string;
      };
      readonly refusal: {
        readonly kind: 'other-number';
        readonly number: string;
      };
    };

    // Disconnects the assistant's phone number, and erases its key. The texts that arrived stay.
    // effects: texts.disconnect
    readonly 'texts.disconnect': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: null;
      readonly refusal: {
        readonly kind: 'no-number';
      };
    };

    // Returns the assistant's own phone number, or null while none is connected.
    // effects: texts.read-number
    readonly 'texts.read-number': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly number: string;
      } | null;
      readonly refusal: never;
    };

    // Lists the triggers that are set, each with its triggerID, the thread it wakes, what it waits for, when it ends and when it last woke the thread. Use it before you set a trigger that may already stand, or to find one to end with triggers_stop. canFire is false when nothing can set the trigger off, and broken then says why.
    // effects: threads.list-waits
    readonly 'threads.list-waits': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: readonly {
        // field: id of threads.wait
        readonly triggerID: string;

        // field: id of conversation.thread
        readonly threadID: string;
        readonly on: string;
        readonly match: unknown;
        readonly windowMinutes: number;
        readonly until: number | null;

        // field: time
        readonly setAtMs: number;
        readonly lastWakeAtMs: number | null;
        readonly canFire: boolean;
        readonly broken: 'match' | 'source-gone' | 'refused' | 'missed' | null;
      }[];
      readonly refusal: never;
    };

    // Returns past messages with who wrote them, their IDs and times, and their thread IDs when you search every thread. Use it to find what was said earlier, such as a date {{ owner.name }} gave or a reply you sent. In {{ owner.name }}'s messages, pasted lists the spans that were pasted or dropped in, not typed. fileIDs lists the files that came with a message. A forgotten message keeps its place with a null text, and no search finds it.
    // effects: threads.read
    readonly 'threads.read': {
      readonly input: {
        readonly threadID?: string;

        // field: id of agents.agent
        readonly agentID?: string;

        // field: time
        readonly from?: number;

        // field: time
        readonly to?: number;
        readonly query?: string;
        readonly about?: string;
        readonly include?: readonly ('user' | 'assistant' | 'others')[];
        readonly newestFirst?: true;
        readonly after?: string;
        readonly limit?: number;
        readonly messageID?: string;
      };
      readonly output: {
        readonly entries: readonly (
          | {
              readonly messageID: string;
              readonly who: 'user' | 'assistant';

              // field: time
              readonly atMs: number;
              readonly text: string | null;
              readonly pasted?: readonly {
                readonly start: number;
                readonly end: number;
                readonly source: 'pasted' | 'dropped';
              }[];
              readonly fileIDs?: readonly string[];
              readonly isCut: boolean;
              readonly threadID?: string;
            }
          | {
              readonly messageID: string;
              readonly who: 'assistant' | 'others';
              readonly sentBy: {
                // field: id of agents.agent
                readonly agentID: string;
                readonly thread?: string;
              };

              // field: time
              readonly atMs: number;
              readonly text: string | null;
              readonly pasted?: readonly {
                readonly start: number;
                readonly end: number;
                readonly source: 'pasted' | 'dropped';
              }[];
              readonly fileIDs?: readonly string[];
              readonly isCut: boolean;
              readonly threadID?: string;
            }
          | {
              readonly messageID: string;
              readonly who: 'assistant' | 'others';
              readonly sentBy: {
                readonly thread: string;
              };

              // field: time
              readonly atMs: number;
              readonly text: string | null;
              readonly pasted?: readonly {
                readonly start: number;
                readonly end: number;
                readonly source: 'pasted' | 'dropped';
              }[];
              readonly fileIDs?: readonly string[];
              readonly isCut: boolean;
              readonly threadID?: string;
            }
          | {
              readonly messageID: string;
              readonly who: 'assistant' | 'others';
              readonly sentBy:
                | {
                    readonly feature: string;
                  }
                | {
                    readonly reminderID: string;
                  };

              // field: time
              readonly atMs: number;
              readonly text: string | null;
              readonly pasted?: readonly {
                readonly start: number;
                readonly end: number;
                readonly source: 'pasted' | 'dropped';
              }[];
              readonly fileIDs?: readonly string[];
              readonly isCut: boolean;
              readonly threadID?: string;
            }
          | {
              readonly kind: 'failed-turn';
              readonly threadID: string;
              readonly turnID: string;

              // field: id of agents.agent
              readonly agentID: string;

              // field: time
              readonly atMs: number;

              // field: outside-text
              readonly failure: string;
              readonly isCut: boolean;
            }
        )[];
        readonly next: string | null;
      };
      readonly refusal: {
        readonly kind:
          | 'unknown-thread'
          | 'unknown-message'
          | 'meaning-not-ready'
          | 'inside-character'
          | 'past-end';
      };
    };

    // Returns when the copy this store was restored from was made, and each thread that was in the middle of something then, or null for a store that was never restored.
    // effects: threads.read-restored
    readonly 'threads.read-restored': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        // field: time
        readonly copiedAtMs: number;
        readonly threads: readonly {
          // field: id of threads.thread
          readonly threadID: string;
          readonly kind: string;
          readonly hasOpenRun: boolean;
          readonly hasOpenStep: boolean;
          readonly openActions: number;
        }[];
      } | null;
      readonly refusal: never;
    };

    // Ends a trigger, whoever set it, so it wakes no thread again. Use it once you no longer need to hear, such as after a code has come. What the trigger already delivered stays, and still wakes the thread.
    // effects: threads.stop-wait
    readonly 'threads.stop-wait': {
      readonly input: {
        // field: id of threads.wait
        readonly triggerID: string;
      };
      readonly output: {
        readonly stopped: true;
      };
      readonly refusal: {
        readonly kind: 'unknown-wait';
        readonly sentence: string;
      };
    };

    // Sets a trigger, which wakes a thread with a message each time something happens, and returns its triggerID. Use it when you need to hear of something later, such as a time that repeats or a reply you expect. When you no longer need it, end it with triggers_stop. Set the trigger before you do what brings the news, because it delivers nothing from before it; recent lists what it just missed, newest first. Asking for the same thing again changes the end and the window of the trigger that stands, and isNew is then false.
    // effects: threads.wait
    readonly 'threads.wait': {
      readonly input: {
        // field: trigger
        readonly when: {
          readonly on: string;
          readonly match: unknown;
        };

        // field: id of conversation.thread
        readonly threadID?: string;

        // field: time
        readonly until?: number;
        readonly windowMinutes?: number;
      };
      readonly output: {
        // field: id of threads.wait
        readonly triggerID: string;
        readonly isNew: boolean;
        readonly recent: readonly {
          // field: time
          readonly atMs: number;

          // field: outside-text
          readonly text: string;
        }[];
      };
      readonly refusal: {
        readonly kind: 'wait-refused';
        readonly sentence: string;
      };
    };

    // Returns the current time in UTC and in local time, with the weekday and the time zone. Use it whenever an answer depends on the date or the time, such as today, tomorrow or how long until a time. The zone is the one from {{ owner.name }}'s newest message, so it follows them when they travel. When timeZoneFrom is settings, no message carried a zone, so {{ owner.name }} may be elsewhere.
    // effects: time.now
    readonly 'time.now': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly utc: string;
        readonly local: string;
        readonly weekday: string;
        readonly timeZone: string;
        readonly timeZoneFrom: 'message' | 'settings';

        // field: time
        readonly nowMs: number;
      };
      readonly refusal: {
        readonly code: 'unknown-zone';
        readonly zone: string;
      };
    };

    // Moves the next time of a trigger that repeats to a later time, and returns the next 3 times. Use it when {{ owner.name }} says "later" to something that repeats. The times after it stay as they are. To drop the next time instead, use triggers_skip. It refuses a trigger for one time, and one that has stopped.
    // effects: time.postpone
    readonly 'time.postpone': {
      readonly input: {
        // field: id of threads.wait
        readonly triggerID: string;

        // field: time
        readonly until: number;
      };
      readonly output: {
        readonly nextAtMs: readonly number[];
      };
      readonly refusal: {
        readonly kind:
          | 'unknown-wait'
          | 'not-repeating'
          | 'no-next-time'
          | 'past'
          | 'not-later'
          | 'too-far';
        readonly sentence: string;
      };
    };

    // Drops the next time of a trigger that repeats, and returns the time it dropped and the next 3 times. Use it when {{ owner.name }} wants to skip one time, such as a class on a holiday. The times after it still come. To move the next time instead, use triggers_postpone. It refuses a trigger for one time, and one that has stopped.
    // effects: time.skip
    readonly 'time.skip': {
      readonly input: {
        // field: id of threads.wait
        readonly triggerID: string;
      };
      readonly output: {
        // field: time
        readonly skippedAtMs: number;
        readonly nextAtMs: readonly number[];
      };
      readonly refusal: {
        readonly kind: 'unknown-wait' | 'not-repeating' | 'no-next-time';
        readonly sentence: string;
      };
    };

    // Keeps a password with the sites that it goes to, or a payment card. Only a page that nixie fills gets the value.
    // effects: vault.add
    readonly 'vault.add': {
      readonly input: {
        readonly kind: 'password' | 'card';
        readonly label: string;
        readonly sites?: readonly string[];
        readonly username?: string | null;
        readonly password?: string;
        readonly isAssistantOwned?: boolean;
        readonly number?: string;
        readonly expiry?: string;
        readonly code?: string;

        // field: id of vault.group
        readonly groupID?: string;
      };
      readonly output: {
        // field: id of vault.entry
        readonly entryID: string;
        readonly warning?: string;
      };
      readonly refusal: {
        readonly kind:
          | 'bad-rules'
          | 'cards-off'
          | 'default-group'
          | 'entry-changed'
          | 'group-exists'
          | 'group-holds-entries'
          | 'is-locked'
          | 'no-field'
          | 'no-lock'
          | 'not-locked'
          | 'page-changed'
          | 'site-known'
          | 'unknown-entry'
          | 'unknown-group'
          | 'wrong-kind'
          | 'wrong-site';
        readonly message: string;
      };
    };

    // Adds a group for entries, so that one rule can cover them all.
    // effects: vault.add-group
    readonly 'vault.add-group': {
      readonly input: {
        readonly name: string;
      };
      readonly output: {
        // field: id of vault.group
        readonly groupID: string;
      };
      readonly refusal: {
        readonly kind:
          | 'bad-rules'
          | 'cards-off'
          | 'default-group'
          | 'entry-changed'
          | 'group-exists'
          | 'group-holds-entries'
          | 'is-locked'
          | 'no-field'
          | 'no-lock'
          | 'not-locked'
          | 'page-changed'
          | 'site-known'
          | 'unknown-entry'
          | 'unknown-group'
          | 'wrong-kind'
          | 'wrong-site';
        readonly message: string;
      };
    };

    // Gives a passkey a copy of the key that opens your locks, which your browser encrypted for that passkey.
    // effects: vault.add-lock-copy
    readonly 'vault.add-lock-copy': {
      readonly input: {
        readonly publicKeyDigest: string;
        readonly passkeyID: string;
        readonly copy: string;
      };
      readonly output: {
        readonly passkeyID: string;
      };
      readonly refusal: {
        readonly kind: 'stale' | 'no-passkey';
      };
    };

    // Adds one site to a saved account and returns the account’s sites. Use it when the account signs in on a new page or when a page already on the account sends its password form to a sign-in site. If the page has forms that send to different sites, pass the control that submits the form you want.
    // effects: vault.add-site
    readonly 'vault.add-site': {
      readonly input: {
        // field: id of computer.view
        readonly viewID: string;

        // field: id of vault.entry
        readonly entryID: string;
        readonly submit?: string;
      };
      readonly output: {
        readonly sites: readonly string[];
      };
      readonly refusal: {
        readonly kind:
          | 'bad-rules'
          | 'cards-off'
          | 'default-group'
          | 'entry-changed'
          | 'group-exists'
          | 'group-holds-entries'
          | 'is-locked'
          | 'no-field'
          | 'no-lock'
          | 'not-locked'
          | 'page-changed'
          | 'site-known'
          | 'unknown-entry'
          | 'unknown-group'
          | 'wrong-kind'
          | 'wrong-site';
        readonly message: string;
      };
    };

    // Changes the password of one of the accounts in the vault, on the site's page for that or on the page that a reset mail opens. nixie makes the new password, types it with the current one where the page asks for that, and submits the form in one step, so you never see either. changed means that the page moved on, and the vault holds the new password. stayed means that the vault keeps the old one, and message says what to do. The page has to be on one of the sites of the account.
    // effects: vault.change-password, vault.change-yours, vault.open-locked
    readonly 'vault.change-password': {
      readonly input: {
        // field: id of computer.view
        readonly viewID: string;

        // field: id of vault.entry
        readonly entryID: string;
        readonly submit: string;
        readonly passwordRules?: {
          readonly maxLength?: number;
          readonly symbols?: boolean;
        };
      };
      readonly output: {
        readonly status: 'changed' | 'stayed';
        readonly filled: readonly string[];
        readonly page: {
          // field: outside-text
          readonly address: string;

          // field: outside-text
          readonly text: string;
        };
        readonly message?: string;
        readonly fields?: readonly {
          readonly control: string;
          readonly role: string | null;
          readonly isFilled: boolean;
          readonly skipped: string | null;
        }[];
      };
      readonly refusal: {
        readonly kind:
          | 'bad-rules'
          | 'cards-off'
          | 'default-group'
          | 'entry-changed'
          | 'group-exists'
          | 'group-holds-entries'
          | 'is-locked'
          | 'no-field'
          | 'no-lock'
          | 'not-locked'
          | 'page-changed'
          | 'site-known'
          | 'unknown-entry'
          | 'unknown-group'
          | 'wrong-kind'
          | 'wrong-site';
        readonly message: string;
      };
    };

    // Moves an entry to another group, gives it a new password, or both. A locked entry takes a new password only with your passkey.
    // effects: vault.edit, vault.end-locked, vault.widen-group
    readonly 'vault.edit': {
      readonly input: {
        // field: id of vault.entry
        readonly entryID: string;

        // field: id of vault.group
        readonly groupID?: string;
        readonly password?: string;
      };
      readonly output: {
        readonly warning?: string;
      };
      readonly refusal: {
        readonly kind:
          | 'bad-rules'
          | 'cards-off'
          | 'default-group'
          | 'entry-changed'
          | 'group-exists'
          | 'group-holds-entries'
          | 'is-locked'
          | 'no-field'
          | 'no-lock'
          | 'not-locked'
          | 'page-changed'
          | 'site-known'
          | 'unknown-entry'
          | 'unknown-group'
          | 'wrong-kind'
          | 'wrong-site';
        readonly message: string;
      };
    };

    // Forgets an entry: its password or its card, its label, username and sites. Saved pages expire separately. The browser signs out of its sites. Restoring an older backup can bring the entry back.
    // effects: vault.forget, vault.end-locked
    readonly 'vault.forget': {
      readonly input: {
        // field: id of vault.entry
        readonly entryID: string;
      };
      readonly output: Readonly<Record<string, never>>;
      readonly refusal: {
        readonly kind:
          | 'bad-rules'
          | 'cards-off'
          | 'default-group'
          | 'entry-changed'
          | 'group-exists'
          | 'group-holds-entries'
          | 'is-locked'
          | 'no-field'
          | 'no-lock'
          | 'not-locked'
          | 'page-changed'
          | 'site-known'
          | 'unknown-entry'
          | 'unknown-group'
          | 'wrong-kind'
          | 'wrong-site';
        readonly message: string;
      };
    };

    // Shows what a sign-in would look at on a page: each field, the frame it is in, what it would take, and why it takes nothing. It types nothing and reads no password. Use it when vault_sign_in finds no field to fill, to see why. savedPageID names the copy of the page, which you can't open.
    // effects: vault.inspect
    readonly 'vault.inspect': {
      readonly input: {
        // field: id of computer.view
        readonly viewID: string;
        readonly kind: 'password' | 'card';
        readonly savePage?: boolean;
      };
      readonly output: {
        readonly origin: string;
        readonly fields: readonly {
          readonly control: string;
          readonly role: string | null;
          readonly origin: string;
          readonly depth: number;
          readonly skipped: string | null;
        }[];
        readonly savedPageID?: string;
      };
      readonly refusal: {
        readonly kind:
          | 'bad-rules'
          | 'cards-off'
          | 'default-group'
          | 'entry-changed'
          | 'group-exists'
          | 'group-holds-entries'
          | 'is-locked'
          | 'no-field'
          | 'no-lock'
          | 'not-locked'
          | 'page-changed'
          | 'site-known'
          | 'unknown-entry'
          | 'unknown-group'
          | 'wrong-kind'
          | 'wrong-site';
        readonly message: string;
      };
    };

    // Lists the accounts in the vault that you can sign in to, each with its sites and its username, and never a password. It also lists every group by name, an empty one too. Use it to find the ID that vault_sign_in takes, or the ID of a group for vault_sign_up. A locked account needs a tap of the passkey of {{ owner.name }} each time.
    // effects: vault.list
    readonly 'vault.list': {
      readonly input: {
        // field: id of vault.group
        readonly groupID?: string;
      };
      readonly output: {
        readonly accounts: readonly {
          // field: id of vault.entry
          readonly entryID: string;
          readonly label: string;
          readonly group: {
            // field: id of vault.group
            readonly groupID: string;
            readonly name: string;
          };
          readonly sites: readonly string[];
          readonly username: string | null;
          readonly isLocked: boolean;
          readonly isPending: boolean;
          readonly warning?: string;
        }[];
        readonly groups: readonly {
          // field: id of vault.group
          readonly groupID: string;
          readonly name: string;
        }[];
      };
      readonly refusal: {
        readonly kind:
          | 'bad-rules'
          | 'cards-off'
          | 'default-group'
          | 'entry-changed'
          | 'group-exists'
          | 'group-holds-entries'
          | 'is-locked'
          | 'no-field'
          | 'no-lock'
          | 'not-locked'
          | 'page-changed'
          | 'site-known'
          | 'unknown-entry'
          | 'unknown-group'
          | 'wrong-kind'
          | 'wrong-site';
        readonly message: string;
      };
    };

    // Locks an entry, so that nixie can’t open it without your passkey. It is refused until locks are set up.
    // effects: vault.lock
    readonly 'vault.lock': {
      readonly input: {
        // field: id of vault.entry
        readonly entryID: string;
      };
      readonly output: Readonly<Record<string, never>>;
      readonly refusal: {
        readonly kind:
          | 'bad-rules'
          | 'cards-off'
          | 'default-group'
          | 'entry-changed'
          | 'group-exists'
          | 'group-holds-entries'
          | 'is-locked'
          | 'no-field'
          | 'no-lock'
          | 'not-locked'
          | 'page-changed'
          | 'site-known'
          | 'unknown-entry'
          | 'unknown-group'
          | 'wrong-kind'
          | 'wrong-site';
        readonly message: string;
      };
    };

    // Gives every entry and group of the vault, with no password and no part of a card. takesCards is false while the wallet is off.
    // effects: vault.read-entries
    readonly 'vault.read-entries': {
      readonly input: Readonly<Record<string, unknown>>;
      readonly output: {
        readonly entries: readonly {
          readonly entryID: string;
          readonly shortID: string | null;
          readonly kind: 'card' | 'password';
          readonly groupID: string;
          readonly label: string | null;
          readonly username: string | null;
          readonly sites: readonly string[];
          readonly isAssistantOwned: boolean;
          readonly isPending: boolean;
          readonly isLocked: boolean;
          readonly isForgotten: boolean;
          readonly refs: readonly string[];
          readonly warning: string | null;
        }[];
        readonly groups: readonly {
          readonly groupID: string;
          readonly name: string;
          readonly isDefault: boolean;
        }[];
        readonly takesCards: boolean;
      };
      readonly refusal: never;
    };

    // Shows whether {{ owner.name }} set up vault locks and how many entries are locked.
    // effects: vault.read-lock
    readonly 'vault.read-lock': {
      readonly input: Readonly<Record<string, unknown>>;
      readonly output: {
        readonly lock: {
          readonly salt: string;
          readonly publicKey: string;
          readonly publicKeyDigest: string;
          readonly copies: readonly {
            readonly passkeyID: string;
            readonly copy: string;
          }[];
          readonly recoveryCopy: string;
          readonly recoveryVersion: number;
          readonly locked: number;
        } | null;
        readonly isSetUp: boolean;
        readonly locked: number;
      };
      readonly refusal: never;
    };

    // Removes a group that holds no entry and is not the default.
    // effects: vault.remove-group
    readonly 'vault.remove-group': {
      readonly input: {
        // field: id of vault.group
        readonly groupID: string;
      };
      readonly output: Readonly<Record<string, never>>;
      readonly refusal: {
        readonly kind:
          | 'bad-rules'
          | 'cards-off'
          | 'default-group'
          | 'entry-changed'
          | 'group-exists'
          | 'group-holds-entries'
          | 'is-locked'
          | 'no-field'
          | 'no-lock'
          | 'not-locked'
          | 'page-changed'
          | 'site-known'
          | 'unknown-entry'
          | 'unknown-group'
          | 'wrong-kind'
          | 'wrong-site';
        readonly message: string;
      };
    };

    // Replaces the recovery code of your locks: keeps the copy that your browser encrypted for the new code, and forgets the one before.
    // effects: vault.replace-recovery-copy
    readonly 'vault.replace-recovery-copy': {
      readonly input: {
        readonly publicKeyDigest: string;
        readonly replaces: number;
        readonly recoveryCopy: string;
      };
      readonly output: {
        readonly recoveryVersion: number;
      };
      readonly refusal: {
        readonly kind: 'stale';
      };
    };

    // Chooses the group of an entry that names none, such as one that a sign-up makes.
    // effects: vault.set-default-group
    readonly 'vault.set-default-group': {
      readonly input: {
        // field: id of vault.group
        readonly groupID: string;
      };
      readonly output: Readonly<Record<string, never>>;
      readonly refusal: {
        readonly kind:
          | 'bad-rules'
          | 'cards-off'
          | 'default-group'
          | 'entry-changed'
          | 'group-exists'
          | 'group-holds-entries'
          | 'is-locked'
          | 'no-field'
          | 'no-lock'
          | 'not-locked'
          | 'page-changed'
          | 'site-known'
          | 'unknown-entry'
          | 'unknown-group'
          | 'wrong-kind'
          | 'wrong-site';
        readonly message: string;
      };
    };

    // Sets up locks: keeps the public half of a key pair that your browser made, with its private half encrypted for one passkey and for a recovery code.
    // effects: vault.set-up-lock
    readonly 'vault.set-up-lock': {
      readonly input: {
        readonly publicKey: string;
        readonly passkeyID: string;
        readonly copy: string;
        readonly recoveryCopy: string;
      };
      readonly output: {
        readonly publicKeyDigest: string;
        readonly recoveryVersion: number;
      };
      readonly refusal: {
        readonly kind: 'has-lock' | 'missing-record' | 'bad-key' | 'no-passkey';
      };
    };

    // Signs in to one of the accounts in the vault on a page that shows the site's sign-in form. You never see the password: the username and the password are typed and the form is submitted in one step. signed-in means that the page moved on and asks for no password, even when it asks for a code. next-step means that the page moved on and asks for a password, as a sign-in in two steps does, so read the new page and sign in on it again. stayed means that the page did not move on, and message says what to do. The page has to be on one of the sites of the account.
    // effects: vault.sign-in, vault.open-locked
    readonly 'vault.sign-in': {
      readonly input: {
        // field: id of computer.view
        readonly viewID: string;

        // field: id of vault.entry
        readonly entryID: string;
        readonly submit: string;
      };
      readonly output: {
        readonly status: 'signed-in' | 'next-step' | 'stayed';
        readonly filled: readonly string[];
        readonly page: {
          // field: outside-text
          readonly address: string;

          // field: outside-text
          readonly text: string;
        };
        readonly message?: string;
        readonly fields?: readonly {
          readonly control: string;
          readonly role: string | null;
          readonly isFilled: boolean;
          readonly skipped: string | null;
        }[];
      };
      readonly refusal: {
        readonly kind:
          | 'bad-rules'
          | 'cards-off'
          | 'default-group'
          | 'entry-changed'
          | 'group-exists'
          | 'group-holds-entries'
          | 'is-locked'
          | 'no-field'
          | 'no-lock'
          | 'not-locked'
          | 'page-changed'
          | 'site-known'
          | 'unknown-entry'
          | 'unknown-group'
          | 'wrong-kind'
          | 'wrong-site';
        readonly message: string;
      };
    };

    // Signs you up for an account of your own on a page that shows a site's sign-up form. nixie makes the password, keeps it in the vault, types it with the username and submits the form in one step, so you never see it. Fill any other field, such as a name, first, and read the page again after that. signed-in and next-step both mean that the page moved on, and the account is ready, even when the page asks for a code. stayed means that the page did not move, so the account stays pending until its first sign-in, and message says what to do.
    // effects: vault.sign-up
    readonly 'vault.sign-up': {
      readonly input: {
        // field: id of computer.view
        readonly viewID: string;
        readonly submit: string;
        readonly label: string;
        readonly username: string;
        readonly passwordRules?: {
          readonly maxLength?: number;
          readonly symbols?: boolean;
        };

        // field: id of vault.group
        readonly groupID?: string;
      };
      readonly output: {
        readonly status: 'signed-in' | 'next-step' | 'stayed';

        // field: id of vault.entry
        readonly entryID: string;
        readonly isPending: boolean;
        readonly filled: readonly string[];
        readonly page: {
          // field: outside-text
          readonly address: string;

          // field: outside-text
          readonly text: string;
        };
        readonly message?: string;
        readonly fields?: readonly {
          readonly control: string;
          readonly role: string | null;
          readonly isFilled: boolean;
          readonly skipped: string | null;
        }[];
      };
      readonly refusal: {
        readonly kind:
          | 'bad-rules'
          | 'cards-off'
          | 'default-group'
          | 'entry-changed'
          | 'group-exists'
          | 'group-holds-entries'
          | 'is-locked'
          | 'no-field'
          | 'no-lock'
          | 'not-locked'
          | 'page-changed'
          | 'site-known'
          | 'unknown-entry'
          | 'unknown-group'
          | 'wrong-kind'
          | 'wrong-site';
        readonly message: string;
      };
    };

    // Unlocks a vault entry once {{ owner.name }} taps their passkey, so nixie can use the entry again without a tap.
    // effects: vault.unlock
    readonly 'vault.unlock': {
      readonly input: {
        // field: id of vault.entry
        readonly entryID: string;
      };
      readonly output: Readonly<Record<string, never>>;
      readonly refusal: {
        readonly kind:
          | 'bad-rules'
          | 'cards-off'
          | 'default-group'
          | 'entry-changed'
          | 'group-exists'
          | 'group-holds-entries'
          | 'is-locked'
          | 'no-field'
          | 'no-lock'
          | 'not-locked'
          | 'page-changed'
          | 'site-known'
          | 'unknown-entry'
          | 'unknown-group'
          | 'wrong-kind'
          | 'wrong-site';
        readonly message: string;
      };
    };

    // Forgets what a purchase bought. Its private checkout page goes too. The amounts, the shop and the date stay, so each total stays right. Restoring an older backup can bring the item back.
    // effects: wallet.forget
    readonly 'wallet.forget': {
      readonly input: {
        // field: id of wallet.purchase
        readonly purchaseID: string;
      };
      readonly output: Readonly<Record<string, never>>;
      readonly refusal: {
        readonly kind:
          | 'bad-amount'
          | 'card-changed'
          | 'no-card-field'
          | 'not-repeating'
          | 'not-unconfirmed'
          | 'page-changed'
          | 'total-changed'
          | 'total-mismatch'
          | 'unconfirmed-repeat'
          | 'unknown-purchase'
          | 'which-card';
        readonly message: string;
      };
    };

    // Marks an unconfirmed purchase as one that the bank never charged. No total counts it any more, and an equal payment no longer asks because of it.
    // effects: wallet.mark-not-charged
    readonly 'wallet.mark-not-charged': {
      readonly input: {
        // field: id of wallet.purchase
        readonly purchaseID: string;
      };
      readonly output: Readonly<Record<string, never>>;
      readonly refusal: {
        readonly kind:
          | 'bad-amount'
          | 'card-changed'
          | 'no-card-field'
          | 'not-repeating'
          | 'not-unconfirmed'
          | 'page-changed'
          | 'total-changed'
          | 'total-mismatch'
          | 'unconfirmed-repeat'
          | 'unknown-purchase'
          | 'which-card';
        readonly message: string;
      };
    };

    // Lists the payment cards in the vault with what you spent with each this month, the purchases that you made with them, and the ones that repeat and that you have not cancelled. Use it to see which card to pay with and what you bought. What a card spent is an estimate in dollars. For an unconfirmed purchase, check the page, a receipt or the shop’s order list. Use wallet_mark_paid if the payment went through or wallet_mark_not_charged if you confirm that it did not. When next is not null, older purchases are left. To mark a repeating purchase as cancelled after you cancelled it on the shop's site, use wallet_cancel.
    // effects: wallet.read
    readonly 'wallet.read': {
      readonly input: {
        readonly limit?: number;

        // field: id of wallet.purchase
        readonly before?: string;
        readonly month?: string;
      };
      readonly output: {
        readonly month: string;
        readonly purchases: readonly {
          // field: id of wallet.purchase
          readonly purchaseID: string;

          // field: time
          readonly atMs: number;
          readonly shop: string;
          readonly amount: string;
          readonly charged: string | null;
          readonly status: 'paid' | 'unconfirmed' | 'not-charged';
          readonly item: string | null;
          readonly allowedBy: 'approval' | 'rule';
          readonly repeats: 'monthly' | 'yearly' | null;
        }[];
        readonly repeating: readonly {
          // field: id of wallet.purchase
          readonly purchaseID: string;
          readonly shop: string;
          readonly item: string | null;
          readonly repeats: 'monthly' | 'yearly' | null;
          readonly charged: string | null;
        }[];
        readonly next: string | null;
        readonly page?: {
          readonly shops: readonly {
            readonly shop: string;
            readonly spent: string;
            readonly purchases: number;
          }[];
          readonly forgottenCards: string;
          readonly unpriced: number;
          readonly details: readonly {
            // field: id of wallet.purchase
            readonly purchaseID: string;
            readonly pageTotal: string | null;
            readonly actionID: string;
            readonly threadID: string | null;
          }[];
        };
        readonly cards: readonly {
          readonly label: string;
          readonly isLocked: boolean;
          readonly spent: string;

          // field: id of vault.entry
          readonly entryID: string;

          // field: id of vault.group
          readonly groupID: string;
        }[];
      };
      readonly refusal: never;
    };

    // Sets or replaces the key for web search. {{ owner.nameAtSentenceStart }} can approve it on a card. A key pasted in chat stays in that transcript.
    // effects: web.connect
    readonly 'web.connect': {
      readonly input: {
        readonly key: string;
      };
      readonly output: {
        readonly isReplaced: boolean;
      };
      readonly refusal: never;
    };

    // Says whether web search has a key, and which.
    // effects: web.connection
    readonly 'web.connection': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: {
        readonly isConnected: boolean;
        readonly provider: string;
        readonly fingerprint: string | null;
      };
      readonly refusal: never;
    };

    // Stops web search, and erases its key.
    // effects: web.disconnect
    readonly 'web.disconnect': {
      readonly input: Readonly<Record<string, never>>;
      readonly output: boolean;
      readonly refusal: never;
    };
  }
}
