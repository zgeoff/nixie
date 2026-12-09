# Spending

Nixie checks spending limits where it can stop the work. It can charge for work that fails. Nixie
can stop model work across the deployment or on the routes that have reached their limits. A task
run can use up its own allowance while the deployment still has room. Paid tools and purchases made
under a standing rule need both permission to spend and room in a separate budget ledger.

Before you change how nixie checks limits or accounts for spending, read the relevant section with
the code open. Trace where nixie checks the limit and records the cost. Check your change against
the rules in that section.

A route is a model gateway path that counts toward its provider's shared allowance. A budget is a
dollar limit for a period. A lift is part of an allow rule that can waive approval for spending up
to a per-purchase amount within one budget.

See the [model gateway](./model-gateway.md) for model requests and provider accounts, the
[decision point](./decision-point.md) for tool checks, and [approvals](./approvals.md) for how nixie
binds the user's approval to a call.

## Deployment caps

With the spending stop enabled, the gateway can refuse model requests inside a turn. The server
rejects local model credentials and profile URL paths because they can bypass gateway accounting or
obscure the sandbox name. Use the server's time zone for the gateway. Start each day and month at
local midnight. The gateway checks recorded spend at admission, so requests already in flight can
take the count past the limit. The gateway holds tasks on a route when that route reaches its limit.
The gateway adds up spending across each provider's routes. When a provider reaches its limit, the
gateway holds tasks on all of its routes.

For the deployment's day and month turn limits, count committed assistant and worker turn ends. A
failed turn can use dollars without leaving a turn-end record. Keep the turn check ahead of approved
calls so a held step leaves those calls queued. Workers check again after getting a slot. The server
rechecks the count in the write transaction before stopping work because a raise or period reset can
make the earlier count stale. Hold model work across the deployment if the gateway loses its
accounting or stays unreachable. If the gateway stays unreachable from startup through the first
poll, the watcher stops model work on that poll. The user cannot resume a task past a deployment
stop.

The user can raise the daily total from the client up to the configured cap. The gateway rejects a
dollar raise for a stale period or a route without a limit of its own. Keep the higher total when
the user submits a lower raise for the same day. The host can raise turns above the cap and the
gateway has its own host override for dollars. Keep a raise whose dollar update went unanswered so
the watcher can resend it. If the gateway refuses a raise, leave the totals as they were, including
any turn total in the request. To correct a count, replace the named gateway count for the period.
The correction can clear the stop once the applicable limits have room.

## Task run allowance

Pin the limits and accounting source when starting a task run. The runner checks the task run's turn
and dollar use before the step starts model work. For a task run with a dollar limit, the gateway
meter sets the sandbox's limit from its count and the remaining dollars. Hold the step when the
runner cannot read the count or confirm the limit. If a step throws after the sandbox refuses a
request at its dollar limit, the runner can end the step as a spending stop. Use only refusals from
the current step so a refusal from an earlier step cannot stop a later one. With the records meter,
the runner prices reported calls and interrupts the turn when the allowance runs out. When the user
raises the allowance, subtract what the task run has spent from the new total. Restore the full
allowance when the user restarts the task run.

## Charging a turn

Keep the task run's dollar accounting independent of the turn's result. Once the runner starts the
conversation step, read the meter when the step returns or throws, including after an interrupt or a
limit exit. Write the reading regardless of whether the step still holds its lease. For a task run
pinned to the records meter, save the priced tally plus compaction spend reported in the step
result. The gateway meter can pick up calls absent from the guest's reports. If an end-of-step read
goes unanswered, the last count stands. A gateway-metered task run waits for final reads of the
sandboxes it metered before it can end. If the gateway reports that a sandbox is gone, keep its last
count.

For each sandbox, subtract its count at the start of the task run from its highest count. Use zero
if there is no starting count. Add worker spend separately. Replace the total on a meter read so a
later read or rebuild cannot add the same dollars again. For older task runs that still price
records, count the larger amount when a failure tally and a turn record describe the same spend.

Workers reserve dollars from their task run's meter so parallel workers cannot claim the same
allowance. Release the reservation on exit and keep the worker's charge. The worker records any
gateway spend beyond its reported usage. If the final read of a registered worker sandbox fails, the
worker charges at least its planned dollars.

The gateway settles each billable reply at most once across stream end, cancellation and shutdown.
It prices complete usage or estimates possible spend it can bound. The gateway skips the charge when
it settles an upstream error response or a stream error with no model reply begun. If the gateway
cannot bound or save possible spend, it treats the count as lost and refuses further model requests.

## Budget ledger

The budget ledger counts millionths of a US dollar by budget ID, period kind and local period start.
Record which budget row each new charge changed so a credit restores room to that period even after
a reset or budget change. For charges that require room, check and charge the whole amount across
the caller's budgets in one write transaction. If any budget is undefined or lacks room, refuse the
charge in full. A charge can fill a budget exactly.

The user's budget definitions take effect when nixie loads them, including raises and period
changes. Use the user's definition when it has the same ID as a built-in budget. Charge paid tool
calls to the tool's day and month budget IDs. Feature budgets have reserved IDs. Read the current
limits from the ledger when charging a feature budget because the list cached for rule parsing can
have an old limit.

Charge before making a direct paid tool call, and credit the charge when recording an error or
refusal without reported billing. Keep the charge when a throw leaves billing uncertain. For an
approved paid tool call, recheck room before making the call and record billable spend with the
result. Allow the charge to overdraw a budget that filled during the call because the provider may
already have billed. Phone calls charge their budgets per started minute and stop when the next
minute cannot fit. See [phone calls](../channels/calls.md).

## Lifts

A matching allow rule can waive approval when the charge fits its per-purchase cap. The action queue
charges the lift's budget in the same transaction that queues the action. If the budget is missing
or full, ask the user to approve the purchase unless they have declined the same action. When the
queue finds an existing action for the call, it reuses the action. Credit the charge if the action
definitely fails or a stop cancels it while it is pending. When the outcome is unknown, keep the
charge even if the user drops the action because the purchase may have gone through. Charge
purchases to the lift budget only when an allow rule waives approval.

## Wallet and purchases

The wallet requires the vault for card secrets and the computer for checkout. Apply a card's monthly
budget only to purchases for which an allow rule waives approval. When the user forgets a card, stop
using its budget. Read lift charges from the ledger and approved spend from purchase records. When
the user forgets a purchase, erase the item text and keep the amounts.

The wallet prepares a payment from the live browser tab and binds the page address, origin, observed
total and card version to the call. It refuses an unusable amount, an unresolved card or tab, or a
non-dollar amount it cannot convert. Check the budget against the declared amount in US dollars,
with a conversion margin for other currencies. A lift needs an unlocked card, its own budget, a
one-time purchase, and a visible total that matches the declared amount and currency. For a locked
card or a repeating purchase, approval needs a fresh passkey tap.

The broker passes card values from the vault to the browser without exposing them to the assistant.
Before filling, the browser refuses a changed page, unsuitable card fields or a form action outside
the allowed origins. If the wallet found a total during preparation, the browser checks that total
again before clicking to submit. If the user approves a payment without a readable total, the
browser has no bound amount to check. Refuse the payment if the card version changes or nixie
restarts and loses the prepared checkout.

Record that submission may happen before sending the fill to the browser. The wallet refuses to
retry a payment with an unknown outcome because the merchant may have charged the card before a
crash or despite an unclear result. Leave the outcome for the user to settle if checkout still shows
card fields, the bank check times out, or the browser lands on another origin. If the user confirms
or drops an unknown attempt with a submission record, record the purchase if it is missing. If the
user confirms the purchase did not happen, credit the lift charge without writing a purchase. See
[actions](../core/actions.md) for how the queue settles an unknown outcome.

The user cancels a repeating purchase at the merchant before marking it cancelled in the wallet. The
wallet refuses to mark an unknown or one-time purchase cancelled.
