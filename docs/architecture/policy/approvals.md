# Proposals and approvals

When a tool call needs approval, nixie records a proposal. The assistant can finish its turn and the
user can keep talking while the action waits. Nixie checks the user's answer against the proposal
and never takes chat text or speech as approval. The user can approve the proposal once to let nixie
attempt the action they reviewed.

```mermaid
flowchart LR
    Ask["Tool call needs approval"] --> Proposal["Recorded proposal"]
    Proposal --> Card["Approval card"]
    Card --> Check["Checked answer"]
    Check -->|Defer until return| Proposal
    Check -->|Decline| Closed["Closed proposal"]
    Check -->|Approve| Action["Approved action"]
    Action --> Outcome["Action outcome"]
```

When you change proposals, cards or answers, trace the affected path in the diagram and code. Check
the change against the rules below.

The user reviews the action on an approval card that the server builds from the proposal.

See the [decision point](decision-point.md) for when a call needs approval and
[actions](../core/actions.md) for how nixie runs an approved call and settles its outcome. See
[authentication](../channels/auth.md) for devices and passkey setup.

## The proposal and its card

Keep the proposal state and lapse time in the proposal module's event log records. Keep the details
and approval handling in the feature that asks. Build the thread card and the digest of open
proposals from the same server records so the user reviews the recorded operation even when the
assistant describes it in chat. The server joins the records, and the web client renders the card.

On an action card with a body, show what the tool would do and details that distinguish this action,
such as the draft mail or the picture and point of a screen click. On a card with details, show why
nixie asked and, when known, the message or task behind it. When the handler is available, read
closed cards by ID to show who answered and whether the action ran. The server's list leaves out
lapsed proposals and proposals whose details cannot be read. A thread card with a missing body shows
that the details are gone and hides the standard answer controls.

When the user defers, mark the existing proposal as deferred. Allow quiet hours to delay the card's
return. Keep the lapse time at or before the action's deadline. Return a card only for the latest
defer of a proposal that is still deferred and has time left. When a caller withdraws from a shared
proposal, keep the card open while another proposer remains.

## The action hash

The action hash ties an answer to the recorded operation. For a new tool call, nixie takes the
SHA-256 of canonical JSON containing the tool name, arguments and resolved destinations. It includes
the deadline and expected page URL or window when supplied. Keep these inputs tied to the recorded
call. Before queuing a new action on approval, read the stored arguments and rebuild the hash from
the stored details. Refuse approval if you cannot read the arguments or the rebuilt hash differs
from the recorded hash. For a reopened action, check that the queue still holds that action for this
proposal with the same hash and arguments.

When the user answers, the browser sends the proposal ID and the hash from the card. If the feature
reports that the operation has changed, refuse the stale answer and let the user review the
refreshed card. For example, a feature can detect that a vault entry shown on the card has changed
even when the stored arguments still match. Require the hash of the offered [rule](rules.md) when
the user chooses Always allow. When the user accepts a trust level for a place, require the hash of
that trust level. Bind those choices separately because they can change what future calls can do.

When the user makes an allowed mail edit, apply the answer to the original card. Queue changed mail
arguments under the card's hash and record the edited operation's hash in the answer. Keep the
queued arguments and refuse mail edits when the user answers a reopened card.

## Answers and retries

Treat the card as a snapshot. At the write that applies a browser answer, the server requires a live
session, a proposal that is still open and within its lapse time, a handler, and a choice that the
server allows. Keep the same guard inside the write for a feature that owns its transaction, so a
revocation or a competing answer between the first read and the write still counts. Commit any queue
entry or release with the approval. If the conditions for running have changed, nixie can still fail
the attempt or ask for approval again.

If the reply goes missing, the same caller can recover the recorded answer or refusal by retrying
with the browser's client action ID. Keep the receipt in the transaction that applies the answer, so
a retry cannot queue a second action. To detect replays, the API checks the caller, procedure and
answer input hash before returning a receipt. The hash includes the text of a mail edit and records
the presence of a note or a memory text edit. A passkey refusal leaves no receipt, so the client can
retry with a new assertion. Apply each answer in a batch separately so a stale card cannot undo
another card's approval.

## Passkey taps

A browser approval for an always-ask proposal or one that lifts an always-ask restriction needs a
passkey check. Require a passkey check when the user trusts a place to act, even on a routine card.
The user can decline or defer without a passkey check. For ordinary checks, bind the assertion to
the session's short-lived challenge for the proposal, action hash and choice, including any supplied
rule or place selection. Retry with a new challenge after verification consumes one.

Open the session's in-memory window after the verified use commits, so a rollback leaves the window
as it was. The window covers later ordinary checks in that session until it expires or the passkey
stops being live. Checking through a window does not extend it. Use the window for ordinary passkey
checks on answers in a batch because a batch carries no assertions. Callers can give ordinary gated
answers without a tap on routes that use the host gate.

If the action needs a secret that a passkey opens, require a fresh tap bound to the proposal ID and
action hash. Accept that tap only for approval without a trust grant. The window, batch and host
paths cannot supply a fresh tap. Have the feature check what the tap supplies before nixie records
passkey use, so the wrong key leaves the proposal unanswered. Keep the opened material in memory for
the approved action's attempt. If nixie loses that material, keep the approval and bind the tap that
resumes the action to the action ID.
