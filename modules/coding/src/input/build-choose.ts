import { SendRefusedError, done, field, invalid, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx, WriteTx } from '@heynixie/kernel';
import { z } from 'zod';
import { pickTries } from '../call/pick-tries.ts';
import { runServiceCall } from '../call/run-service-call.ts';
import { probeIsConnected } from '../connection/probe-is-connected.ts';
import { toContacts } from '../connection/to-contacts.ts';
import { CODING_KINDS, READS_CODING } from '../constants.ts';
import { writeCodingEvent } from '../record/write-coding-event.ts';
import { codingRefusal } from '../refusals/coding-refusal.ts';
import type { CodingRefusal } from '../refusals/coding-refusal.ts';
import { describeCodingRefusal } from '../refusals/describe-coding-refusal.ts';
import { codingIDField } from '../sessions/coding-id-field.ts';
import { readService } from '../state/read-service.ts';
import type { CodingParts, CodingScope, MenuAnswer, MenuChoice } from '../types.ts';
import { readInputImpact } from './read-input-impact.ts';
import { readInputPlan } from './read-input-plan.ts';
import { readSessionName } from './read-session-name.ts';

const chooseInput = z.strictObject({
  codingID: codingIDField,
  menuToken: z
    .string()
    .min(1)
    .exactOptional()
    .describe('The exact token from the menu you are answering. Leave it out to read the menu.'),
  option: z
    .int()
    .min(1)
    .exactOptional()
    .describe(
      'The number returned with the option to pick, such as 1. Pass it with the label. Leave it out when reading or dismissing the menu.',
    ),
  label: z
    .string()
    .exactOptional()
    .describe(
      'The exact label shown on the option to pick, such as "Allow once". Leave it out when reading or dismissing the menu.',
    ),
  isDismissed: z
    .literal(true)
    .exactOptional()
    .describe(
      'Set to true to dismiss the menu without picking an option. Leave it out when reading or picking.',
    ),
});

const menuOption = z.object({
  number: z.int(),
  label: field.outsideText(),
  isTicked: z.boolean().nullable(),
  isPicked: z.boolean(),
});

const menuOutput = z.object({
  text: field.outsideText(),
  options: z.array(menuOption),
  token: z.string(),
});

const chooseOutput = z.object({
  menu: menuOutput.nullable(),
  pressed: field.outsideText().nullable(),
});

const chooseSelection = z.union([
  z.object({ token: z.string(), option: z.int(), label: z.string() }),
  z.object({ token: z.string(), isDismissed: z.literal(true) }),
]);

const chooseIntent = z.object({
  codingID: z.string(),
  externalID: z.string(),
  choice: chooseSelection.nullable(),
});

type ChooseInput = z.output<typeof chooseInput>;

type ChooseOutput = z.output<typeof chooseOutput>;

type ChooseIntent = z.output<typeof chooseIntent>;

const DESCRIPTION = [
  'Reads the menu a coding session is stopped on, such as a permission prompt, and picks an option.',
  'Use it to answer the menu. Call with only codingID to see its text, options and token, then pass that token as menuToken to answer it.',
  'For ordinary words, use coding_steer.',
  'After a press, you get what was pressed and the next menu if there is one. If you lose the answer, read the menu again before you decide what to do.',
].join(' ');

const MISSING_MENU =
  'Read this session’s menu again with coding_choose and use the token it returns.';

export function buildChoose(
  parts: CodingParts,
): Operation<
  CodingScope,
  ChooseInput,
  ChooseOutput,
  CodingRefusal,
  undefined,
  ChooseIntent,
  MenuAnswer
> {
  return {
    description: DESCRIPTION,
    input: chooseInput,
    output: chooseOutput,
    content: ['label'],
    refusal: codingRefusal,
    describeRefusal: describeCodingRefusal,
    recordsUse: [CODING_KINDS.wordsKept],
    isOffered: probeIsConnected,
    check: async (input, tx) => {
      const choice = pickChoice(input);

      if (
        choice === null &&
        (input.menuToken !== undefined ||
          input.option !== undefined ||
          input.label !== undefined ||
          input.isDismissed !== undefined)
      ) {
        return invalid(
          ['menuToken'],
          'Pass the menu token with an option and its label or with isDismissed.',
        );
      }

      const plan = await readInputPlan(tx, input.codingID);

      if (plan.kind === 'refused') {
        return refuse(plan.refusal);
      }

      return choice !== null && (await readKeptMenu(tx, input.codingID, choice.token)) === null
        ? invalid(['menuToken'], MISSING_MENU)
        : undefined;
    },
    impact: async (input, tx) => {
      if (input.menuToken !== undefined) {
        return readInputImpact(tx, input.codingID);
      }

      const service = await readService(tx);

      return { ...READS_CODING, contacts: toContacts(service) };
    },
    describe: async (input, tx) => {
      const name = await readSessionName(tx, input.codingID);

      const choice = pickChoice(input);

      if (choice === null) {
        return { sentence: `Read the menu in the coding session ${name}`, fields: [] };
      }

      const menu = await readKeptMenu(tx, input.codingID, choice.token);

      return {
        sentence:
          'isDismissed' in choice
            ? `Dismiss the menu in the coding session ${name}`
            : `Pick ${choice.label} in the coding session ${name}`,
        fields: menu === null ? [] : [{ label: 'Menu', value: menu.text }],
      };
    },
    apply: async (tx, input) => {
      const plan = await readInputPlan(tx, input.codingID);

      return plan.kind === 'refused'
        ? refuse(plan.refusal)
        : tx.send({
            codingID: plan.intent.codingID,
            externalID: plan.intent.externalID,
            choice: pickChoice(input),
          });
    },
    send: {
      intent: chooseIntent,
      retry: { kind: 'never' },
      whenUnknown: 'fail',
      waitMs: parts.settings.toolWaitMs,
      tries: pickTries,
      attempt: async (intent, context) => {
        const choice = intent.choice;

        if (choice === null) {
          const read = await runServiceCall(context, parts, (called) =>
            called.service.readMenu(called.line, intent.externalID),
          );

          return { menu: readMenuAnswer(read), pressed: null };
        }

        const menu = await context.read((tx) => readKeptMenu(tx, intent.codingID, choice.token));

        if (menu === null) {
          throw new SendRefusedError(MISSING_MENU, { changed: 'nothing' });
        }

        const answer = await runServiceCall(context, parts, (called) =>
          called.service.choose(called.line, intent.externalID, { ...choice, token: menu.token }),
        );

        return readMenuAnswer(answer);
      },
      record: async (tx, intent, outcome) => {
        const sent = outcome.kind === 'done' ? outcome.sent : null;
        const recorded = sent === null ? null : await writeMenuAnswer(tx, intent.codingID, sent);

        return recorded === null ? undefined : done(recorded);
      },
    },
  };
}

function pickChoice(input: ChooseInput): MenuChoice | null {
  const token = input.menuToken;
  const option = input.option;
  const label = input.label;

  if (token === undefined) {
    return null;
  }

  if (input.isDismissed === true) {
    return option === undefined && label === undefined ? { token, isDismissed: true } : null;
  }

  return option === undefined || label === undefined ? null : { token, option, label };
}

const keptMenu = z.object({
  menu: z.object({ token: z.string(), text: z.string() }),
});

async function readKeptMenu(tx: ReadTx<CodingScope>, codingID: string, token: string) {
  const eventID = token.split('.', 1).at(0);

  if (eventID === undefined || buildMenuToken(tx, codingID, eventID) !== token) {
    return null;
  }

  const payload = await tx.readPayload(eventID);

  if (payload.kind !== 'present') {
    return null;
  }

  const parsed = keptMenu.safeParse(payload.payload);

  return parsed.success ? parsed.data.menu : null;
}

function buildMenuToken(tx: ReadTx<CodingScope>, codingID: string, eventID: string): string {
  return `${eventID}.${tx.fingerprint(`coding-menu:${codingID}:${eventID}`)}`;
}

function readMenuAnswer<Value>(answer: { kind: 'ok'; value: Value } | { kind: 'missing' }): Value {
  if (answer.kind === 'missing') {
    throw new SendRefusedError('The coding session has ended.', { changed: 'nothing' });
  }

  return answer.value;
}

async function writeMenuAnswer(
  tx: WriteTx<CodingScope>,
  codingID: string,
  sent: MenuAnswer,
): Promise<ChooseOutput> {
  const menu = sent.menu;
  const pressed = sent.pressed;

  if (menu === null) {
    return { pressed, menu };
  }

  const eventID = await writeCodingEvent(tx, {
    kind: CODING_KINDS.wordsKept,
    sessionID: codingID,
    clear: {},
    payload: { menu: { token: menu.token, text: menu.text } },
  });

  const token = buildMenuToken(tx, codingID, eventID);

  return { pressed, menu: { ...menu, token, options: [...menu.options] } };
}
