import { collectOfferedToolNames } from '@heynixie/server/test-utils';
import type { ScriptedModelRequest, ScriptedReply } from '@heynixie/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildReminderReplies } from './build-reminder-replies';
import { buildTaskSkillReplies } from './build-task-skill-replies';
import type { controlRoutes } from './control-routes';

type ScriptedBody = NonNullable<ScriptedModelRequest['body']>;

// The replies one `script-reply` queues. A started task's first turn asks the same model while the
// conversation's next turn does, so each reply names the thread it answers: only the conversation
// holds the task tool.
export function buildScriptedReplies(
  reply: z.output<typeof controlRoutes.addReply.input>,
): ScriptedReply[] {
  const forConversation = pickTurnFilter(reply);

  const forCost =
    reply.outputTokens === undefined
      ? {}
      : { usage: { input_tokens: 10, output_tokens: reply.outputTokens } };

  const memory =
    reply.memory === undefined
      ? []
      : [
          {
            toolUse: {
              name: 'mcp__nixie__memory_remember',
              input: { text: reply.memory, gist: 'a scripted note', topic: 'verify' },
            },
          },
        ];

  const reminder = reply.reminder === undefined ? [] : buildReminderReplies(reply.reminder);

  const forgetMessage =
    reply.forgetMessage === undefined
      ? []
      : [
          {
            toolUse: {
              name: 'mcp__nixie__forget_message',
              input: { record: reply.forgetMessage },
            },
          },
        ];

  const ruleCondition =
    reply.ruleCondition === undefined
      ? []
      : [
          {
            toolUse: {
              name: 'mcp__nixie__rule_propose_mandate',
              input: {
                title: reply.ruleCondition.title,
                rules: [
                  {
                    outcome: 'allow',
                    tools: ['memory.remember'],
                    cel: reply.ruleCondition.cel,
                    note: reply.ruleCondition.note,
                  },
                ],
              },
            },
          },
        ];

  const drawing = reply.draw === undefined ? [] : buildDrawingReplies(reply.draw);

  const notebook =
    reply.notebook === undefined ? [] : buildNotebookReplies(reply.notebook, forConversation);

  const mailWatch =
    reply.mailWatch === undefined
      ? []
      : [
          {
            toolUse: {
              name: 'mcp__nixie__mail_wake_set',
              input: { from: [reply.mailWatch.from], window: '1m' },
            },
          },
        ];

  const mailRead = reply.mailRead === undefined ? [] : buildMailReadReplies(reply.mailRead.from);

  const mcpCall =
    reply.mcpCall === undefined
      ? []
      : [
          {
            toolUse: {
              name: `mcp__nixie__${reply.mcpCall.tool.replace('.', '_')}`,
              input: reply.mcpCall.input,
            },
          },
        ];

  const skillRead =
    reply.skillRead === undefined
      ? []
      : reply.skillRead.names.map((name) => ({
          toolUse: { name: 'mcp__nixie__skill_read', input: { name } },
        }));

  const phoneWatch =
    reply.phoneWatch === undefined
      ? []
      : [
          {
            toolUse: {
              name: 'mcp__nixie__phone_wake_set',
              input: { from: [reply.phoneWatch.from], window: '1m' },
            },
          },
        ];

  const phoneRead =
    reply.phoneRead === undefined ? [] : buildPhoneReadReplies(reply.phoneRead.from);

  const phoneSend =
    reply.phoneSend === undefined
      ? []
      : [{ toolUse: { name: 'mcp__nixie__phone_send', input: reply.phoneSend } }];

  const gmailWatch =
    reply.gmailWatch === undefined
      ? []
      : [
          {
            toolUse: {
              name: 'mcp__nixie__gmail_wake_set',
              input: { from: [reply.gmailWatch.from], window: '1m' },
            },
            ...forConversation,
          },
        ];

  const gmailReply = reply.gmailReply === undefined ? [] : buildGmailReplyReplies(reply.gmailReply);

  const calendarInvite =
    reply.calendarInvite === undefined ? [] : buildCalendarInviteReplies(reply.calendarInvite);

  const driveCreate =
    reply.driveCreate === undefined ? [] : buildDriveCreateReplies(reply.driveCreate);

  const retireNote =
    reply.retireNote === undefined
      ? []
      : [{ toolUse: { name: 'mcp__nixie__notebook_retire', input: { note: reply.retireNote } } }];

  const forgetNote =
    reply.forgetNote === undefined
      ? []
      : [{ toolUse: { name: 'mcp__nixie__notebook_forget', input: { id: reply.forgetNote } } }];

  const handover =
    reply.handover === undefined
      ? []
      : [
          {
            toolUse: {
              name: 'mcp__nixie__computer_handover',
              input: { reason: reply.handover.reason },
            },
            ...forConversation,
          },
        ];

  // the turn reads the record of its own ask as it ends, and answers it with one more reply
  const handoverAnswer =
    reply.handover === undefined
      ? []
      : [{ text: 'I will wait for you to take over.', ...forConversation }];

  const codingStart =
    reply.codingTask === undefined
      ? []
      : [
          {
            toolUse: {
              name: 'mcp__nixie__coding_start',
              input: reply.codingTask,
            },
            ...forConversation,
          },
        ];

  if (reply.task === undefined) {
    return [
      ...memory,
      ...reminder,
      ...forgetMessage,
      ...ruleCondition,
      ...drawing,
      ...notebook,
      ...mailWatch,
      ...mailRead,
      ...mcpCall,
      ...skillRead,
      ...phoneWatch,
      ...phoneRead,
      ...phoneSend,
      ...gmailWatch,
      ...gmailReply,
      ...calendarInvite,
      ...driveCreate,
      ...retireNote,
      ...forgetNote,
      ...handover,
      ...codingStart,
      { text: reply.text, ...forCost, ...forConversation },
      ...handoverAnswer,
    ];
  }

  const { reply: taskReply, memory: taskMemory, skillReads, skillReport, ...task } = reply.task;
  const forTask = { when: (body: ScriptedBody) => !isConversationTurn(body) };

  // A task writes memory only when its start grants the read and the tool
  const taskStart =
    taskMemory === undefined ? task : { ...task, memory: 'read', tools: ['memory.remember'] };

  const taskProposal =
    taskMemory === undefined
      ? []
      : [
          {
            toolUse: {
              name: 'mcp__nixie__memory_remember',
              input: { text: taskMemory, gist: 'a scripted note', topic: 'verify' },
            },
            ...forTask,
          },
        ];

  return [
    ...memory,
    ...reminder,
    ...forgetMessage,
    ...ruleCondition,
    ...notebook,
    ...mailWatch,
    ...mailRead,
    ...mcpCall,
    ...skillRead,
    ...phoneWatch,
    ...phoneRead,
    ...phoneSend,
    ...gmailWatch,
    ...gmailReply,
    ...calendarInvite,
    ...driveCreate,
    ...retireNote,
    ...forgetNote,
    ...handover,
    { toolUse: { name: 'mcp__nixie__task_start', input: taskStart }, ...forConversation },
    { text: reply.text, ...forCost, ...forConversation },
    ...handoverAnswer,
    ...taskProposal,
    ...buildTaskSkillReplies({ skills: task.skills, skillReads, skillReport }, forTask),
    { text: taskReply, ...forTask },
    ...(skillReport === undefined ? [] : [{ text: skillReport.answer, ...forConversation }]),
  ];
}

// The conversation's turn alone offers the task start tool, loaded or deferred. The consent checker's
// request and the SDK's own requests offer none of nixie's tools.
export function isConversationTurn(body: ScriptedBody): boolean {
  return collectOfferedToolNames(body).includes('mcp__nixie__task_start');
}

// The consent checker asks the same model before a Gmail wake rule is set, so those replies wait
// for a request that offers the wake tool.
function pickTurnFilter(reply: z.output<typeof controlRoutes.addReply.input>): {
  when?: (body: ScriptedBody) => boolean;
} {
  if (reply.gmailWatch !== undefined) {
    return { when: isGmailWakeTurn };
  }

  if (reply.task === undefined && reply.codingTask === undefined) {
    return {};
  }

  return { when: isConversationTurn };
}

function isGmailWakeTurn(body: ScriptedBody): boolean {
  return collectOfferedToolNames(body).includes('mcp__nixie__gmail_wake_set');
}

// A draw, an edit of the picture it made, and a list of the pictures. The edit names the picture
// by the ID the draw's result gave the model.
function buildDrawingReplies(
  draw: NonNullable<z.output<typeof controlRoutes.addReply.input>['draw']>,
) {
  return [
    { toolUse: { name: 'mcp__nixie__image_draw', input: { prompt: draw.prompt } } },
    {
      toolUse: {
        name: 'mcp__nixie__image_draw',
        input: (body: ScriptedBody) => ({ prompt: draw.edit, from: readLastImageID(body) }),
      },
    },
    { toolUse: { name: 'mcp__nixie__image_list', input: {} } },
    ...(draw.send === true
      ? [
          {
            toolUse: {
              name: 'mcp__nixie__file_send',
              input: (body: ScriptedBody) => ({ file: readLastImageID(body) }),
            },
          },
        ]
      : []),
  ];
}

function readLastImageID(body: ScriptedBody): string {
  const seen = JSON.stringify(body.messages);
  const imageID = [...seen.matchAll(/image\\*":\\*"(?<id>[a-z0-9]+)/gu)].at(-1)?.groups?.['id'];

  invariant(imageID !== undefined, 'the request holds no image ID');

  return imageID;
}

interface ReplyCondition {
  readonly when?: (body: ScriptedBody) => boolean;
}

// A note, a private note, and a link from the private note to the first. The link names each note
// by the result of the write that carried its title, so a refused write, or a note from an earlier
// turn, never gets linked: the request fails instead.
function buildNotebookReplies(
  notebook: NonNullable<z.output<typeof controlRoutes.addReply.input>['notebook']>,
  when: ReplyCondition,
) {
  return [
    {
      ...when,
      toolUse: {
        name: 'mcp__nixie__notebook_write',
        input: { title: notebook.title, body: notebook.body, tags: ['verify'] },
      },
    },
    {
      ...when,
      toolUse: {
        name: 'mcp__nixie__notebook_write',
        input: { title: notebook.privateTitle, body: notebook.privateBody, isPrivate: true },
      },
    },
    {
      ...when,
      toolUse: {
        name: 'mcp__nixie__notebook_link',
        input: (body: ScriptedBody) => ({
          from: readWrittenNoteID(body, notebook.privateTitle),
          to: { note: readWrittenNoteID(body, notebook.title) },
          type: 'cites',
          reason: 'the private note rests on it',
        }),
      },
    },
  ];
}

const toolUseBlockSchema = z.looseObject({
  type: z.literal('tool_use'),
  id: z.string(),
  name: z.string(),
  input: z.looseObject({ title: z.string().exactOptional() }),
});

const toolResultBlockSchema = z.looseObject({
  type: z.literal('tool_result'),
  tool_use_id: z.string(),
  content: z.unknown(),
});

function readWrittenNoteID(body: ScriptedBody, title: string): string {
  const blocks = (body.messages ?? []).flatMap(
    (message) => z.array(z.unknown()).safeParse(message.content).data ?? [],
  );

  const write = blocks
    .map((block) => toolUseBlockSchema.safeParse(block))
    .filter((parsed) => parsed.success)
    .map((parsed) => parsed.data)
    .findLast((use) => use.name === 'mcp__nixie__notebook_write' && use.input.title === title);

  invariant(write !== undefined, `the request holds no write of the note "${title}"`);

  const result = blocks
    .map((block) => toolResultBlockSchema.safeParse(block))
    .filter((parsed) => parsed.success)
    .map((parsed) => parsed.data)
    .find((block) => block.tool_use_id === write.id);

  const noteID = /"?note\\*":\\*"(?<id>[a-z0-9]+)/u.exec(JSON.stringify(result?.content))?.groups?.[
    'id'
  ];

  invariant(noteID !== undefined, `the write of the note "${title}" returned no note ID`);

  return noteID;
}

// A list of the unread mail from one sender, and the open of the newest mail it lists. The list
// puts the newest first, in the order the mailbox stored the mail. The open names the mail by the ID
// that the list's result gave, so a list with no mail fails the request instead.
function buildMailReadReplies(from: string) {
  return [
    { toolUse: { name: 'mcp__nixie__mail_list', input: { unread: true, from } } },
    {
      toolUse: {
        name: 'mcp__nixie__mail_read',
        input: (body: ScriptedBody) => ({ message: readListedMailID(body) }),
      },
    },
  ];
}

function readListedMailID(body: ScriptedBody): string {
  const blocks = (body.messages ?? []).flatMap(
    (message) => z.array(z.unknown()).safeParse(message.content).data ?? [],
  );

  const results = blocks
    .map((block) => toolResultBlockSchema.safeParse(block))
    .filter((parsed) => parsed.success)
    .map((parsed) => parsed.data);

  const listed = JSON.stringify(results.at(-1)?.content);
  const mailID = /mails\\*":\[\{\\*"message\\*":\\*"(?<id>[a-z0-9]+)/u.exec(listed)?.groups?.['id'];

  invariant(mailID !== undefined, 'the result of the list names no mail');

  return mailID;
}

// A list of the texts from one sender, and the open of the newest text it lists. The open names the
// text by the ID that the list's result gave, so a list with no text fails the request instead.
function buildPhoneReadReplies(from: string) {
  return [
    { toolUse: { name: 'mcp__nixie__phone_list', input: { from } } },
    {
      toolUse: {
        name: 'mcp__nixie__phone_read',
        input: (body: ScriptedBody) => ({ text: readListedTextID(body) }),
      },
    },
  ];
}

function readListedTextID(body: ScriptedBody): string {
  const blocks = (body.messages ?? []).flatMap(
    (message) => z.array(z.unknown()).safeParse(message.content).data ?? [],
  );

  const results = blocks
    .map((block) => toolResultBlockSchema.safeParse(block))
    .filter((parsed) => parsed.success)
    .map((parsed) => parsed.data);

  const listed = JSON.stringify(results.at(-1)?.content);
  const textID = /texts\\*":\[\{\\*"text\\*":\\*"(?<id>[a-z0-9]+)/u.exec(listed)?.groups?.['id'];

  invariant(textID !== undefined, 'the result of the list names no text');

  return textID;
}

// A search of the connected Google account's mail, the open of the first mail it lists, and a reply
// to that mail. Both later calls name the mail by the ID that the search's result gave, so a search
// that lists no mail fails the request instead.
function buildGmailReplyReplies(
  gmail: NonNullable<z.output<typeof controlRoutes.addReply.input>['gmailReply']>,
) {
  return [
    { toolUse: { name: 'mcp__nixie__gmail_search', input: { query: gmail.query } } },
    {
      toolUse: {
        name: 'mcp__nixie__gmail_read',
        input: (body: ScriptedBody) => ({ message: readSearchedMailID(body) }),
      },
    },
    {
      toolUse: {
        name: 'mcp__nixie__gmail_reply',
        input: (body: ScriptedBody) => ({
          message: readSearchedMailID(body),
          text: gmail.text,
          ...(gmail.html === undefined ? {} : { html: gmail.html }),
        }),
      },
    },
  ];
}

function readSearchedMailID(body: ScriptedBody): string {
  const seen = JSON.stringify(body.messages);

  const mailID = /messages\\*":\[\{\\*"message\\*":\\*"(?<id>[a-z0-9.]+)/u.exec(seen)?.groups?.[
    'id'
  ];

  invariant(mailID !== undefined, 'the result of the search names no mail');

  return mailID;
}

// A list of the connected Google account's events in the span of the new event, and an invitation
// of the guest to it.
function buildCalendarInviteReplies(
  invite: NonNullable<z.output<typeof controlRoutes.addReply.input>['calendarInvite']>,
) {
  return [
    {
      toolUse: {
        name: 'mcp__nixie__calendar_list_events',
        input: { from: invite.start, to: invite.end },
      },
    },
    {
      toolUse: {
        name: 'mcp__nixie__calendar_create_event_with_guests',
        input: {
          title: invite.title,
          start: invite.start,
          end: invite.end,
          guests: [invite.guest],
        },
      },
    },
  ];
}

// A search of the connected Google account's files, and the creation of a text file. The create
// reads the first file that the search's result lists, so a search that fails or lists no file
// fails the request instead of letting the create run.
function buildDriveCreateReplies(
  create: NonNullable<z.output<typeof controlRoutes.addReply.input>['driveCreate']>,
) {
  return [
    { toolUse: { name: 'mcp__nixie__drive_search', input: { query: create.query } } },
    {
      toolUse: {
        name: 'mcp__nixie__drive_create',
        input: (body: ScriptedBody) => {
          readSearchedFileID(body);

          return { name: create.name, text: create.text, as: 'text' };
        },
      },
    },
  ];
}

function readSearchedFileID(body: ScriptedBody): string {
  const seen = JSON.stringify(body.messages);
  const fileID = /files\\*":\[\{\\*"file\\*":\\*"(?<id>[^"\\]+)/u.exec(seen)?.groups?.['id'];

  invariant(fileID !== undefined, 'the result of the search lists no file');

  return fileID;
}
