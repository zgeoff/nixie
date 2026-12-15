import { buildTransactionLog, writeRecordsInTransaction } from '@heynixie/log/records';
import { writeInboxRecordsInTransaction } from '@heynixie/tasks/inbox';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { arrivedFieldsSchema, triggerMailArrivedCodec } from '../record/trigger-mail-arrived-codec';
import type {
  MessageArrivalEvent,
  StoredTextFields,
  TextArrivalEvent,
  TriggerCoreContext,
  TriggersTables,
  WakeSources,
} from '../types';
import { buildSourceKey } from '../utils/build-source-key';
import type { WokeMail } from './build-mail-woke-input';
import { buildMailWokeInput } from './build-mail-woke-input';
import { buildMailboxKey } from './build-mailbox-key';
import { buildTargetTaskID } from './build-target-task-id';
import { collectArrivalMatches } from './collect-arrival-matches';
import { endRulesOfEndedTasks } from './end-rules-of-ended-tasks';
import { pickArrivalPlan } from './pick-arrival-plan';
import { readLiveWakeRules } from './read-live-wake-rules';

// One mail arrival in the deliver transaction. It is dropped when its key is held, its mailbox is not
// its source's, or no rule takes it. Otherwise the core writes one arrival record, and one wake for
// each target with a ready rule. Returns false when it wrote no arrival record.
export async function writeMailArrival(
  tx: Transaction<unknown>,
  core: TriggerCoreContext,
  sourceID: string,
  event: MessageArrivalEvent | TextArrivalEvent,
): Promise<boolean> {
  const sourceKey = buildSourceKey(sourceID, event.dedupeKey);

  const key = await tx
    .$extendTables<TriggersTables>()
    .selectFrom('trigger_keys')
    .select('source_key')
    .where('source_key', '=', sourceKey)
    .executeTakeFirst();

  if (key !== undefined || !isMailboxOfSource(event, sourceID, core.wakeSources)) {
    return false;
  }

  const live = await readLiveWakeRules(tx, event.mailbox);

  const needsOwner =
    event.mailbox.kind === 'own' &&
    live.some((entry) => entry.rule.match.from?.includes('@owner') === true);

  const ownerEmails =
    needsOwner && core.readOwnerEmails !== undefined ? await core.readOwnerEmails(tx) : [];

  const matches = collectArrivalMatches(live, event.payload, ownerEmails);

  const ended = await endRulesOfEndedTasks(tx, core, [
    ...new Set(matches.map((entry) => buildTargetTaskID(entry.rule.target))),
  ]);

  const kept = matches.filter((entry) => !ended.has(buildTargetTaskID(entry.rule.target)));

  if (kept.length === 0) {
    return false;
  }

  const plan = pickArrivalPlan(kept, core.clock.now());

  // A text that its feature forgot, or began to forget, since the source read it wakes nothing and
  // leaves no copy: the arrival takes the sender and body that the feature holds now.
  const held = event.kind === 'text' ? await readHeldText(tx, core, event) : null;

  if (event.kind === 'text' && held === null) {
    return false;
  }

  const mail = {
    ...toArrivalFields(event),
    ...(held === null ? {} : { from: held.from, body: held.body }),
  };

  const [arrived] = await writeRecordsInTransaction(tx, core.log, [
    {
      kind: triggerMailArrivedCodec.kind,
      definitions: core.definitions(),
      payload: triggerMailArrivedCodec.encode({
        source: sourceID,
        dedupeKey: event.dedupeKey,
        mailbox: buildMailboxKey(event.mailbox),
        messageID: mail.messageID,
        threadID: mail.threadID,
        receivedAt: mail.receivedAt,
        matches: plan.flatMap((target) =>
          target.rules.map((rule) => ({
            ruleID: rule.ruleID,
            targetTaskID: target.targetTaskID,
            isHeld: !target.isNow,
          })),
        ),
      }),
      erasable: arrivedFieldsSchema.parse({
        from: mail.from,
        subject: mail.subject,
        ...(mail.body === undefined ? {} : { body: mail.body }),
      }),
    },
  ]);

  if (arrived === undefined) {
    throw new Error('the log wrote no record for the arrival');
  }

  await tx
    .$extendTables<TriggersTables>()
    .insertInto('wake_arrival_cleanup')
    .values({ arrived_seq: arrived.sequence })
    .execute();

  const now = plan.filter((target) => target.isNow);

  if (now.length > 0) {
    await writeInboxRecordsInTransaction(
      tx,
      core,
      now.map((target) =>
        buildMailWokeInput(core, {
          targetTaskID: target.targetTaskID,
          rules: target.rules,
          mails: [{ ...mail, arrived: arrived.sequence }],
        }),
      ),
    );
  }

  return true;
}

function isMailboxOfSource(
  event: MessageArrivalEvent | TextArrivalEvent,
  sourceID: string,
  sources: WakeSources,
): boolean {
  if (event.kind === 'text') {
    return event.mailbox.sourceID === sourceID && sources.texts.has(sourceID);
  }

  return match(event.mailbox)
    .with({ kind: 'own' }, (own) => sources.mail.get(own.key) === sourceID)
    .with({ kind: 'connection' }, (connection) => connection.source === sourceID)
    .with({ kind: 'source' }, () => false)
    .exhaustive();
}

function readHeldText(
  tx: Transaction<unknown>,
  core: TriggerCoreContext,
  event: TextArrivalEvent,
): Promise<StoredTextFields | null> {
  const source = core.wakeSources.texts.get(event.mailbox.sourceID);

  return source === undefined
    ? Promise.resolve(null)
    : source.readFields(buildTransactionLog(core.log, tx), event.payload.messageID);
}

// A text has no thread and no subject, and its body takes their place in the wake.
function toArrivalFields(event: MessageArrivalEvent | TextArrivalEvent): Omit<WokeMail, 'arrived'> {
  const mailbox = buildMailboxKey(event.mailbox);

  if (event.kind === 'message') {
    return { mailbox, ...event.payload };
  }

  return {
    mailbox,
    messageID: event.payload.messageID,
    threadID: '',
    receivedAt: event.payload.receivedAt,
    from: event.payload.from,
    subject: '',
    body: event.payload.body,
  };
}
