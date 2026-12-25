import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectToolResults } from './collect-tool-results.ts';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

type GoogleScript = Pick<
  z.output<typeof controlRoutes.addReply.input>,
  'calendarCreate' | 'driveCreate' | 'gmailReply' | 'gmailWatch'
>;

// The calls on the connected Google account that a scripted reply asks for, in the order they run.
export function buildGoogleReplies(script: GoogleScript): ScriptedReply[] {
  return [
    ...(script.gmailWatch === undefined ? [] : buildMailWatch(script.gmailWatch)),
    ...(script.gmailReply === undefined ? [] : buildMailReply(script.gmailReply)),
    ...(script.calendarCreate === undefined
      ? []
      : [{ toolUse: { name: 'calendar_create_event', input: script.calendarCreate } }]),
    ...(script.driveCreate === undefined
      ? []
      : [{ toolUse: { name: 'drive_create', input: script.driveCreate } }]),
  ];
}

// A wait names its account, so the model lists the accounts first.
function buildMailWatch(watch: NonNullable<GoogleScript['gmailWatch']>): ScriptedReply[] {
  return [
    { toolUse: { name: 'google_list_accounts', input: {} } },
    {
      toolUse: {
        name: 'triggers_set',
        input: (body: ScriptedBody) => ({
          when: {
            on: 'google.mail-arrived',
            match: { accountID: getFirstAccountID(body), from: [watch.from] },
          },
        }),
      },
    },
  ];
}

const accountSchema = z.looseObject({ accountID: z.string() });
const listedSchema = z.looseObject({ accounts: z.array(accountSchema) });

function getFirstAccountID(body: ScriptedBody): string {
  const listed = collectToolResults(body, 'google_list_accounts').at(-1);
  const account = listedSchema.safeParse(listed?.value).data?.accounts[0];

  invariant(account !== undefined, 'no Google account is connected');

  return account.accountID;
}

// The newest mail that the search finds is the one that the model answers.
function buildMailReply(reply: NonNullable<GoogleScript['gmailReply']>): ScriptedReply[] {
  const { query, ...words } = reply;

  return [
    { toolUse: { name: 'gmail_search', input: { query } } },
    {
      toolUse: {
        name: 'gmail_reply',
        input: (body: ScriptedBody) => ({ messageID: getFoundMessageID(body), ...words }),
      },
    },
  ];
}

const messageSchema = z.looseObject({ messageID: z.string() });
const foundSchema = z.looseObject({ messages: z.array(messageSchema) });

function getFoundMessageID(body: ScriptedBody): string {
  const found = collectToolResults(body, 'gmail_search').at(-1);
  const message = foundSchema.safeParse(found?.value).data?.messages[0];

  invariant(message !== undefined, 'the search found no mail');

  return message.messageID;
}
