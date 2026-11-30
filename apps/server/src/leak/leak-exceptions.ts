import type { LeakExceptions } from '../types';

// The places where the code breaks the feature rules today. Each entry names the work item whose
// retrofit removes it, or says why an ordinary word that matches a feature stays. A test fails on an
// entry that matches nothing.
export const leakExceptions: LeakExceptions = {
  owned: {
    google: ['modules/api/src/connection'],
    voice: [
      'libs/contract/src/contract/calls-contract.ts',
      'modules/api/src/session/create-calls-off-procedures.ts',
    ],
    devices: [
      'libs/contract/src/contract/contract.ts',
      'libs/contract/src/contract/devices-contract.ts',
      'modules/api/src/session/create-devices-off-procedures.ts',
      'modules/api/src/session/feature-procedures.ts',
      'modules/api/src/enrolment/claim-enrolment-code.ts',
      'modules/api/src/live/create-live-procedures.ts',
      'modules/api/src/session/create-session-procedures.ts',
    ],
    mcp: [
      'libs/contract/src/contract/contract.ts',
      'libs/contract/src/contract/host-contract.ts',
      'libs/contract/src/contract/host-mcp-contract.ts',
      'libs/contract/src/contract/live-topic-schema.ts',
      'libs/contract/src/contract/mcp-contract.ts',
      'libs/contract/src/contract/mcp-notice-schema.ts',
      'libs/contract/src/contract/mcp-sign-in-state-prefix.ts',
      'libs/contract/src/index.ts',
      'modules/api/src/session/create-host-mcp-off-procedures.ts',
      'modules/api/src/session/create-mcp-off-procedures.ts',
      'modules/api/src/session/feature-procedures.ts',
      'modules/api/src/api/create-api-router.ts',
      'modules/api/src/host/create-host-router.ts',
    ],
    images: [
      'libs/contract/src/contract/contract.ts',
      'libs/contract/src/contract/images-contract.ts',
      'libs/contract/src/contract/live-topic-schema.ts',
      'libs/contract/src/contract/record-schema.ts',
      'modules/api/src/image',
    ],
    spend: [
      'libs/contract/src/contract/contract.ts',
      'libs/contract/src/contract/host-contract.ts',
      'libs/contract/src/contract/live-topic-schema.ts',
      'libs/contract/src/contract/spend-set-count-input-schema.ts',
      'libs/contract/src/contract/spend-set-count-output-schema.ts',
      'libs/contract/src/contract/spend-stop-schema.ts',
      'libs/contract/src/index.ts',
      'modules/api/src/session/create-spend-off-procedures.ts',
      'modules/api/src/session/feature-procedures.ts',
      'modules/sessions/src/step/run-conversation-step.ts',
      'modules/sessions/src/worker/create-worker-stops.ts',
      'modules/sessions/src/worker/run-worker.ts',
    ],
    computer: [
      'libs/contract/src/contract/computer-contract.ts',
      'libs/contract/src/contract/contract.ts',
      'libs/contract/src/contract/live-topic-schema.ts',
      'modules/api/src/computer',
      'modules/api/src/index.ts',
      'modules/api/src/place/create-place-procedures.ts',
      'modules/api/src/types.ts',
      'modules/sandbox/src/sandbox/sandbox-image-keys.ts',
      'modules/sandbox/src/types.ts',
    ],
    code: [
      'libs/contract/src/contract/contract.ts',
      'libs/contract/src/file/code-file-schema.ts',
      'modules/api/src/image/write-image-forget.ts',
      'modules/api/src/record/write-record-forget.ts',
      'modules/api/src/types.ts',
      'modules/sandbox/src/sandbox/sandbox-image-keys.ts',
      'modules/sandbox/src/sandbox/sandbox-kinds.ts',
      'modules/sandbox/src/sandbox/sandbox-sizes.ts',
    ],
  },
  names: [
    {
      where: 'modules/tasks/src/entries/runs/index.ts',
      names: ['code'],
      removedBy: 'never',
      reason: 'the code-made summary of a run end, text that code wrote and no sandbox',
    },
    {
      where: 'modules/tasks/src/report/code-made-summaries.ts',
      names: ['code'],
      removedBy: 'never',
      reason: 'the code-made summary of a run end, text that code wrote and no sandbox',
    },
    {
      where: 'modules/tasks/src/run/write-run-end-in-transaction.ts',
      names: ['code'],
      removedBy: 'never',
      reason: 'the code-made summary of a run end, text that code wrote and no sandbox',
    },
    {
      where: 'modules/log/src/record/decision-schema.ts',
      names: ['code'],
      removedBy: 'never',
      reason: 'the code check of a policy decision, a check that code runs and no sandbox',
    },
    {
      where: 'modules/log/src/types.ts',
      names: ['code'],
      removedBy: 'never',
      reason: 'the code check of a policy decision, a check that code runs and no sandbox',
    },
    {
      where: 'modules/policy/src/consent/check-consent.ts',
      names: ['code'],
      removedBy: 'never',
      reason: 'the code check of a policy decision, a check that code runs and no sandbox',
    },
    {
      where: 'modules/policy/src/rule/make-decision-point.ts',
      names: ['code'],
      removedBy: 'never',
      reason: 'the code check of a policy decision, a check that code runs and no sandbox',
    },
    {
      where: 'modules/policy/src/rule/to-stored-decision.ts',
      names: ['code'],
      removedBy: 'never',
      reason: 'the code check of a policy decision, a check that code runs and no sandbox',
    },
    {
      where: 'modules/policy/src/condition/build-condition-view.ts',
      names: ['code'],
      removedBy: 'never',
      reason: 'the part of a condition shown as code on a card, text and no sandbox',
    },
    {
      where: 'modules/policy/src/condition/render-condition-words.ts',
      names: ['code'],
      removedBy: 'never',
      reason: 'the part of a condition shown as code on a card, text and no sandbox',
    },
    {
      where: 'modules/policy/src/condition/types.ts',
      names: ['code'],
      removedBy: 'never',
      reason: 'the part of a condition shown as code on a card, text and no sandbox',
    },
    {
      where: 'libs/contract/src/contract/passkey-contract.ts',
      names: ['code'],
      removedBy: 'never',
      reason: 'the host sign-in code, a one-time code and no sandbox',
    },
    {
      where: 'libs/contract/src/contract/place-entry-schema.ts',
      names: ['phone'],
      removedBy: 'never',
      reason:
        'the phone kind of a place key, a phone number of any channel and not the phone feature',
    },
    {
      where: 'libs/contract/src/contract/memory-view-contract.ts',
      names: ['search'],
      removedBy: 'never',
      reason: 'the search mode of the memory view, and not the web search feature',
    },
    {
      where: 'modules/api/src/enrolment/claim-enrolment-code.ts',
      names: ['code'],
      removedBy: 'never',
      reason: 'the enrolment code, a one-time code and no sandbox',
    },
    {
      where: 'modules/api/src/enrolment/create-secret.ts',
      names: ['code'],
      removedBy: 'never',
      reason: 'the enrolment code, a one-time code and no sandbox',
    },
    {
      where: 'modules/api/src/enrolment/write-enrolment-code.ts',
      names: ['code'],
      removedBy: 'never',
      reason: 'the enrolment code, a one-time code and no sandbox',
    },
    {
      where: 'modules/api/src/enrolment/write-issued-code.ts',
      names: ['code'],
      removedBy: 'never',
      reason: 'the enrolment code, a one-time code and no sandbox',
    },
    {
      where: 'modules/api/src/passkey',
      names: ['code'],
      removedBy: 'never',
      reason: 'the sign-in code, a one-time code and no sandbox',
    },
    {
      where: 'modules/api/src/memory/create-memory-view-procedures.ts',
      names: ['search'],
      removedBy: 'never',
      reason: 'the search mode of the memory view, and not the web search feature',
    },
    {
      where: 'libs/contract/src/contract/approval-contract.ts',
      names: ['coding'],
      removedBy: 'GEO-2881',
    },
    {
      where: 'modules/api/src/kept/write-owner-message.ts',
      names: ['images'],
      removedBy: 'never',
      reason: 'the photos the owner attaches to a message, and not the image tools',
    },
    {
      where: 'modules/connections/src/consent',
      names: ['code'],
      removedBy: 'never',
      reason: 'the OAuth authorization code and its verifier, and no sandbox',
    },
    {
      where: 'modules/budgets/src/types.ts',
      names: ['spend'],
      removedBy: 'never',
      reason:
        'the stored name of the ledger table, which a released migration created and the oldest reader still reads',
    },
    {
      where: 'modules/credentials',
      names: ['code'],
      removedBy: 'never',
      reason: 'the OAuth code verifier, and no sandbox',
    },
    {
      where: 'modules/memory',
      names: ['search'],
      removedBy: 'never',
      reason: 'the search mode of memory recall, and not the web search feature',
    },
    {
      where: 'modules/models/src/role/role-needs.ts',
      names: ['images'],
      removedBy: 'never',
      reason: 'a model that reads the images in its input, and not the image tools',
    },
    {
      where: 'modules/models/src/session/model-session-opened-codec.ts',
      names: ['images'],
      removedBy: 'never',
      reason:
        'a model session rebuilt because the images in its input filled it, and not the image tools',
    },
    {
      where: 'modules/notebook',
      names: ['search'],
      removedBy: 'never',
      reason: 'the search mode of the note index, and not the web search feature',
    },
    {
      where: 'modules/policy',
      names: ['spend'],
      removedBy: 'never',
      reason:
        'the spend effect of a purchase and the spend counts of a budget, words of the rule and budget files that any purchase uses, and not the spending stop',
    },
    {
      where: 'modules/policy/src/place',
      names: ['phone'],
      removedBy: 'never',
      reason:
        'the phone kind of a place key, a phone number of any channel and not the phone feature',
    },
    {
      where: 'modules/sessions/src/inbox/render-mail-woke.ts',
      names: ['mail'],
      removedBy: 'never',
      reason:
        'the word that a wake of a connection mailbox or a mailbox of the assistant shows the model, and not the mail feature',
    },
    {
      where: 'modules/sessions/src/task/read-started-run.ts',
      names: ['code'],
      removedBy: 'GEO-2881',
    },
    {
      where: 'modules/sessions/src/turn/run-resumed-turn.ts',
      names: ['images'],
      removedBy: 'never',
      reason:
        'a model session rebuilt because the images in its input filled it, and not the image tools',
    },
    {
      where: 'modules/sessions/src/types.ts',
      names: ['images'],
      removedBy: 'never',
      reason:
        'a model session rebuilt because the images in its input filled it, and not the image tools',
    },
    {
      where: 'modules/sessions/src/utils/memory-recalled-codec.ts',
      names: ['search'],
      removedBy: 'never',
      reason: 'the search mode of memory recall, and not the web search feature',
    },
    {
      where: 'modules/skills',
      names: ['github'],
      removedBy: 'GEO-2881',
    },
  ],
  imports: [
    { where: 'modules/actions', imports: ['@heynixie/connectors'], removedBy: 'GEO-2881' },
    { where: 'modules/api', imports: ['@heynixie/connectors'], removedBy: 'GEO-2881' },
    { where: 'modules/sessions', imports: ['@heynixie/connectors'], removedBy: 'GEO-2881' },
  ],
};
