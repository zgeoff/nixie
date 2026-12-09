# Proposals and approvals

When nixie asks for a new tool approval, it records a proposal so the assistant can finish its turn
and the user can keep talking while the action waits. The user answers through a checked operation
tied to the proposal. Chat text and speech carry conversation, so the assistant's reading of a “yes”
cannot authorize an action. An approval gives nixie permission to attempt the operation the user
reviewed.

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

A proposal is a recorded request that waits for the user's answer. An approval is the user's
permission to use that proposal once. A card is the server's account of what the user is being asked
to approve.

The [decision point](decision-point.md) explains why a call asks. [Actions](../core/actions.md)
explains how an approved call runs and how nixie settles its outcome.
[Authentication](../channels/auth.md) covers devices and passkey setup.

## The proposal and its card

The proposal module in `modules/proposals` owns the state and lapse time recorded in the event log.
The feature that asks owns the details and applies approvals. Build the thread card and the approval
digest, which gathers open proposals, from the same server records so an assistant reply cannot
stand in for the details of the operation. Find that join in `modules/api/src/approval` and the card
in `apps/web/src/approval`.

On an action card with a body, show what the tool would do and details that distinguish this action,
such as the draft mail or the picture and point of a screen click. On a card with details, show why
nixie asked and, when known, the message or task behind it. Read closed cards by ID when their
handler is available to show who answered and whether the action ran. The server's list leaves out
lapsed proposals and proposals whose details cannot be read. A thread card with a missing body shows
that the details are gone and hides the standard answer controls.

A defer sets the same proposal to deferred. Quiet hours can move its return, but the action's
deadline still caps its lapse. Return a card only for the latest defer of a proposal that is still
deferred and has time left. For a shared proposal, withdrawal removes the caller's stake, meaning
its claim on the proposal. The card stays open while another proposer still has a stake.

## The action hash

The action hash ties an answer to the recorded operation. To hash a new tool call,
`modules/policy/src/action` takes the SHA-256 of canonical JSON containing the tool name, arguments
and resolved destinations. It includes the deadline and expected page URL or window when supplied.
Keep these inputs tied to the recorded call. To queue a new action on approval, the handler needs
readable arguments and must rebuild the hash from the stored details. A stored hash beside changed
arguments cannot make them approvable. For a reopened action, check that the queue still holds that
action for this proposal with the same hash and arguments.

The browser answers with the proposal ID and the hash from the card. If the feature reports that the
operation has changed, refuse the stale answer and let the user review the refreshed card. For
example, a feature can detect that a vault entry shown on the card has changed even when the stored
arguments still match. Always allow needs the hash of the offered [rule](rules.md), and accepting a
card's place offer needs the hash of the offered trust level. Bind those choices separately because
they can change what future calls can do.

An allowed mail edit still answers the original card. Queue changed mail arguments under the card's
hash and record the edited operation's hash in the answer. Keep those two hashes distinct when
changing the edit path. A reopened action keeps its queued arguments and refuses mail edits.

## Answers and retries

Treat the card as a snapshot. At the write that applies a browser answer, the server requires a live
session, a proposal that is still open and within its lapse time, a handler, and a choice that the
server allows. Keep the same guard inside the write for a feature that owns its transaction, so a
revocation or a competing answer between the first read and the write still counts. Commit any queue
entry or release with the approval. The attempt can still fail or ask again if the conditions for
running have changed.

The browser's client action ID lets the same caller recover a recorded answer or refusal after a
lost reply. Keep the receipt in the transaction that applies the answer, so a retry cannot queue a
second action. The API checks the caller, procedure and answer input hash before returning a
receipt. That hash serves replay detection. It includes the text of a mail edit and records the
presence of a note or a memory text edit. A passkey refusal leaves no receipt, so the client can
retry with a new assertion. A batch settles its answers separately, so a stale card does not undo
another card's approval.

## Passkey taps

A browser approval for an always-ask proposal or one that lifts an always-ask restriction needs a
passkey check. Trusting a place to act needs one even on a routine card. Decline and defer leave
that gate alone. For ordinary checks, bind the assertion in `modules/api/src/passkey` to the
session's short-lived challenge for the proposal, action hash and choice, including the supplied
rule or place selection. Retry with a new challenge after verification consumes one.

Open the session's in-memory window after the verified use commits, so a rollback leaves the window
as it was. The window covers later ordinary checks in that session until it expires or the passkey
stops being live. Checking through a window does not extend it. A batch carries no assertions and
relies on the window for ordinary gated answers. Host routes that use the host gate can make
ordinary gated answers without a tap.

When an action needs a secret that a passkey opens, require a fresh tap bound to the proposal and
action hash. That tap covers approval without a trust grant. The window, batch and host paths cannot
supply it. The feature validates what the tap supplies before nixie records passkey use, so the
wrong key leaves the proposal unanswered. Keep the opened material in memory for the approved
action's attempt. If the material is lost, the action can wait for a new tap bound to the action ID
while its approval stands.
