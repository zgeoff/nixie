import type { LeakExceptions } from '../types';

// `owned` lists a feature's code in a core package; `names`, each ordinary word matching a feature
// ID. `chex name-leaks` fails on a listed name that matches nothing in its `where`, and on an owned
// path in the folders it reads that holds no name of its feature, such as a deleted path.
export const leakExceptions: LeakExceptions = {
  owned: {
    google: ['modules/tools/src/deferral/tool-groups.ts', 'modules/api/src/connection'],
    mail: [
      'modules/tools/src/deferral/tool-groups.ts',
      'libs/contract/src/contract/approval-contract.ts',
      'modules/api/src/approval/build-hashed-input.ts',
      'modules/policy/src/action/make-action-proposal-handler.ts',
      'modules/proposals/src/answer/check-answer.ts',
      'modules/proposals/src/answer/proposal-kind-handler.ts',
    ],
    vault: [
      'libs/contract/src/contract/challenge-for-schema.ts',
      'libs/contract/src/contract/contract.ts',
      'libs/contract/src/contract/live-topic-schema.ts',
      'libs/contract/src/contract/vault-contract.ts',
      'libs/contract/src/contract/vault-write-request-schema.ts',
      'modules/credentials/src/create-credential-store.ts',
      'libs/contract/src/index.ts',
      'modules/api/src/api/create-api-router.ts',
      'modules/api/src/index.ts',
      'modules/api/src/passkey/create-passkey-procedures.ts',
      'modules/api/src/session/create-vault-off-procedures.ts',
      'modules/api/src/session/feature-procedures.ts',
      'modules/api/src/types.ts',
      'modules/credentials/src/index.ts',
      'modules/credentials/src/types.ts',
      'modules/credentials/src/vault/create-vault-credentials.ts',
      'modules/credentials/src/vault/create-vault-section.ts',
      'modules/credentials/src/vault/types.ts',
      'modules/policy/src/rule/collect-task-rule-changes.ts',
      'modules/policy/src/rule/is-rule-match-inside.ts',
      'modules/policy/src/rule/is-rule-match.ts',
      'modules/policy/src/rule/render-rule.ts',
      'modules/policy/src/rule/rule-body-schema.ts',
      'modules/policy/src/rule/to-rule-form.ts',
      'modules/definitions/src/index.ts',
      'modules/definitions/src/mandate/mandate-input-schema.ts',
      'modules/definitions/src/mandate/pick-vault-group-rules.ts',
      'modules/definitions/src/mandate/write-mandate-proposal.ts',
      'modules/log/src/record/log-record-topics.ts',
    ],
    wallet: [
      'libs/contract/src/contract/contract.ts',
      'libs/contract/src/contract/error-status-map.ts',
      'libs/contract/src/contract/live-topic-schema.ts',
      'libs/contract/src/contract/vault-contract.ts',
      'libs/contract/src/contract/wallet-contract.ts',
      'modules/api/src/api/create-api-router.ts',
      'modules/api/src/session/create-wallet-off-procedures.ts',
      'modules/api/src/session/feature-procedures.ts',
    ],
    phone: ['modules/tools/src/deferral/tool-groups.ts'],
    coding: ['modules/tools/src/deferral/tool-groups.ts'],
    voice: [
      'libs/contract/src/contract/calls-contract.ts',
      'modules/api/src/session/create-calls-off-procedures.ts',
      'libs/contract/src/contract/error-status-map.ts',
    ],
    devices: [
      'modules/tools/src/deferral/tool-groups.ts',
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
      'libs/contract/src/contract/error-status-map.ts',
    ],
    images: [
      'modules/tools/src/deferral/tool-groups.ts',
      'modules/connectors/src/image',
      'modules/connectors/src/entries/image',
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
      'libs/contract/src/contract/error-status-map.ts',
    ],
    listen: [
      'modules/connectors/src/listen',
      'modules/connectors/src/entries/listen',
      'modules/api/src/record/create-conversation-procedures.ts',
    ],
    search: [
      'modules/connectors/src/search',
      'modules/connectors/src/entries/search',
      'modules/connectors/src/types.ts',
    ],
    computer: [
      'modules/tools/src/deferral/tool-groups.ts',
      'modules/connectors/src/computer',
      'modules/connectors/src/entries/computer',
      'libs/contract/src/contract/computer-contract.ts',
      'libs/contract/src/contract/contract.ts',
      'libs/contract/src/contract/live-topic-schema.ts',
      'modules/api/src/computer',
      'modules/api/src/index.ts',
      'modules/api/src/place/create-place-procedures.ts',
      'modules/api/src/types.ts',
      'modules/sandbox/src/sandbox/sandbox-image-keys.ts',
      'modules/sandbox/src/types.ts',
      'libs/contract/src/contract/error-status-map.ts',
    ],
    code: [
      'modules/tools/src/deferral/tool-groups.ts',
      'modules/connectors/src/code',
      'modules/connectors/src/entries/code',
      'modules/connectors/src/computer/build-shell-tools.ts',
      'libs/contract/src/contract/contract.ts',
      'libs/contract/src/file/code-file-schema.ts',
      'modules/api/src/types.ts',
      'modules/sandbox/src/sandbox/sandbox-image-keys.ts',
      'modules/sandbox/src/sandbox/sandbox-kinds.ts',
      'modules/sandbox/src/sandbox/sandbox-sizes.ts',
      'libs/contract/src/contract/error-status-map.ts',
    ],
  },
  names: [
    {
      where: 'modules/tasks/src/entries/runs/index.ts',
      names: ['code'],
      reason: 'the code-made summary of a run end, text that code wrote and no sandbox',
    },
    {
      where: 'modules/tasks/src/report/code-made-summaries.ts',
      names: ['code'],
      reason: 'the code-made summary of a run end, text that code wrote and no sandbox',
    },
    {
      where: 'modules/tasks/src/run/write-run-end-in-transaction.ts',
      names: ['code'],
      reason: 'the code-made summary of a run end, text that code wrote and no sandbox',
    },
    {
      where: 'modules/log/src/record/decision-schema.ts',
      names: ['code'],
      reason: 'the code check of a policy decision, a check that code runs and no sandbox',
    },
    {
      where: 'modules/log/src/types.ts',
      names: ['code'],
      reason: 'the code check of a policy decision, a check that code runs and no sandbox',
    },
    {
      where: 'modules/policy/src/condition/build-condition-view.ts',
      names: ['code'],
      reason: 'the part of a condition shown as code on a card, text and no sandbox',
    },
    {
      where: 'modules/policy/src/condition/render-condition-words.ts',
      names: ['code'],
      reason: 'the part of a condition shown as code on a card, text and no sandbox',
    },
    {
      where: 'modules/policy/src/condition/types.ts',
      names: ['code'],
      reason: 'the part of a condition shown as code on a card, text and no sandbox',
    },
    {
      where: 'libs/contract/src/contract/passkey-contract.ts',
      names: ['code'],
      reason: 'the host sign-in code, a one-time code and no sandbox',
    },
    {
      where: 'libs/contract/src/contract/place-entry-schema.ts',
      names: ['phone'],
      reason:
        'the phone kind of a place key, a phone number of any channel and not the phone feature',
    },
    {
      where: 'modules/tools/src/tool-name/renamed-tool-names.ts',
      names: ['listen', 'search'],
      reason:
        'the old names of renamed tools, which stored rules and definitions may still hold, and no feature code',
    },
    {
      where: 'libs/contract/src/contract/memory-view-contract.ts',
      names: ['search'],
      reason: 'the search mode of the memory view, and not the web search feature',
    },
    {
      where: 'modules/api/src/enrolment/claim-enrolment-code.ts',
      names: ['code'],
      reason: 'the enrolment code, a one-time code and no sandbox',
    },
    {
      where: 'modules/api/src/enrolment/create-secret.ts',
      names: ['code'],
      reason: 'the enrolment code, a one-time code and no sandbox',
    },
    {
      where: 'modules/api/src/enrolment/write-enrolment-code.ts',
      names: ['code'],
      reason: 'the enrolment code, a one-time code and no sandbox',
    },
    {
      where: 'modules/api/src/enrolment/write-issued-code.ts',
      names: ['code'],
      reason: 'the enrolment code, a one-time code and no sandbox',
    },
    {
      where: 'modules/api/src/passkey',
      names: ['code'],
      reason: 'the sign-in code, a one-time code and no sandbox',
    },
    {
      where: 'modules/api/src/memory/create-memory-view-procedures.ts',
      names: ['search'],
      reason: 'the search mode of the memory view, and not the web search feature',
    },
    {
      where: 'modules/api/src/kept/write-owner-message.ts',
      names: ['images'],
      reason: 'the photos the owner attaches to a message, and not the image tools',
    },
    {
      where: 'modules/connections/src/consent',
      names: ['code'],
      reason: 'the OAuth authorization code and its verifier, and no sandbox',
    },
    {
      where: 'modules/budgets/src/types.ts',
      names: ['spend'],
      reason:
        'the stored name of the ledger table, which a released migration created and the oldest reader still reads',
    },
    {
      where: 'modules/api/src/approval/read-approval-items.ts',
      names: ['spend'],
      reason:
        'the spend effect of an action whose outcome is unknown, which offers the answer that gives its charge back, and not the spending stop',
    },
    {
      where: 'modules/credentials',
      names: ['code'],
      reason: 'the OAuth code verifier, and no sandbox',
    },
    {
      where: 'modules/memory',
      names: ['search'],
      reason: 'the search mode of memory recall, and not the web search feature',
    },
    {
      where: 'modules/models/src/index.ts',
      names: ['images'],
      reason:
        'the fields of a transcript record that leaves older images out of a model input, and not the image tools',
    },
    {
      where: 'modules/models/src/loop/loop-harness-definition.ts',
      names: ['openai'],
      reason:
        'the model provider that a loop profile on its API key reaches, and not the OpenAI image adapter',
    },
    {
      where: 'modules/models/src/loop/loop-profile-schema.ts',
      names: ['images'],
      reason: 'the most images that one model request carries, and not the image tools',
    },
    {
      where: 'modules/models/src/role/role-needs.ts',
      names: ['images'],
      reason: 'a model that reads the images in its input, and not the image tools',
    },
    {
      where: 'modules/models/src/session/model-session-opened-codec.ts',
      names: ['images'],
      reason:
        'a model session rebuilt because the images in its input filled it, and not the image tools',
    },
    {
      where: 'modules/models/src/transcript',
      names: ['images'],
      reason:
        'the transcript record that leaves older images out of a model input, and not the image tools',
    },
    {
      where: 'modules/notebook',
      names: ['search'],
      reason: 'the search mode of the note index, and not the web search feature',
    },
    {
      where: 'modules/policy',
      names: ['spend'],
      reason:
        'the spend effect of a purchase and the spend counts of a budget, words of the rule and budget files that any purchase uses, and not the spending stop',
    },
    {
      where: 'modules/policy/src/place',
      names: ['phone'],
      reason:
        'the phone kind of a place key, a phone number of any channel and not the phone feature',
    },
    {
      where: 'modules/sessions/src/inbox/render-mail-woke.ts',
      names: ['mail'],
      reason:
        'the word that a wake of a connection mailbox or a mailbox of the assistant shows the model, and not the mail feature',
    },
    {
      where: 'modules/sessions/src/loop',
      names: ['images'],
      reason:
        'the transcript record that leaves older images out of a loop step input, and the images of a message, and not the image tools',
    },
    {
      where: 'modules/sessions/src/turn/run-resumed-turn.ts',
      names: ['images'],
      reason:
        'a model session rebuilt because the images in its input filled it, and not the image tools',
    },
    {
      where: 'modules/sessions/src/types.ts',
      names: ['images'],
      reason:
        'a model session rebuilt because the images in its input filled it, and not the image tools',
    },
    {
      where: 'modules/sessions/src/utils/memory-recalled-codec.ts',
      names: ['search'],
      reason: 'the search mode of memory recall, and not the web search feature',
    },
  ],
};
