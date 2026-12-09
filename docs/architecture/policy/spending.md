# Spending

Nixie checks for room to spend where it can stop the work and can charge for work that fails. The
deployment can stop model work across nixie or on the routes that have reached their limits. A task
run can use up its own allowance while the deployment still has room. Paid tools and purchases made
under a standing rule use a separate budget ledger, so permission to spend and room to spend both
matter.

A route is a model gateway path that counts toward its provider's shared allowance. A budget is a
dollar limit for a period. A lift is part of an allow rule that can waive the ask for spending up to
a per-purchase amount within one budget.

See the [model gateway](./model-gateway.md) for model requests and provider accounts, the
[decision point](./decision-point.md) for tool checks, and [approvals](./approvals.md) for how nixie
binds the user's approval to a call.

## Deployment caps

With the spending stop enabled, the gateway can refuse model requests inside a turn. The server
rejects local model credentials and profile URL paths because they can bypass gateway accounting or
obscure the sandbox name. An answering gateway must use the server's time zone. Day and month
boundaries use local midnight. The gateway checks recorded spend at admission, so requests already
in flight can take the count past the limit. A route limit holds tasks on that route. A provider
limit combines spend across its routes and holds tasks on those routes.

For the deployment's day and month turn limits, count committed assistant and worker turn ends. A
failed turn can use dollars without leaving a turn-end record. Keep the turn check ahead of approved
calls so a held step leaves those calls queued. Workers check again after getting a slot. The server
rechecks a turn-limit trip in the write transaction because a raise or period reset can make the
earlier count stale. Lost gateway accounting or a sustained outage also holds model work across the
deployment. If the gateway stays unreachable from startup through the first poll, the watcher trips
the stop on that poll. The user cannot resume a task past a deployment stop.

A client raise sets a daily total, up to the configured cap. The gateway rejects a dollar raise for
a stale period or a route without a limit of its own. A client raise preserves a higher earlier
raise for the same day. The host can raise turns above the cap and the gateway has its own host
override for dollars. Keep a raise whose dollar update went unanswered so the watcher can resend it.
A gateway refusal leaves the raise unapplied, including any bundled turn increase. A count
correction replaces the named gateway count for that period and can clear that stop once the
applicable limits have room.

## Task run allowance

New task runs pin their limits and accounting source. The runner checks the run's turn and dollar
use before the step starts model work. For a run with a dollar limit, the gateway meter sets the
sandbox's limit from its count and the remaining dollars. Hold the step when the runner cannot read
the count or confirm the limit. A sandbox refusal can end a throwing step at its dollar limit. Use
refusals from the current step to avoid ending a later step on a stale refusal. With the records
meter, the runner prices reported calls and interrupts the turn when the allowance runs out. A raise
gives the work the raised total less what it already used. A restart gives it the full allowance.

## Charging a turn

Keep the task run's dollar accounting independent of the turn's result. Once the runner starts the
conversation step, it attempts the end read when the step returns or throws, including after an
interrupt or a limit exit. The meter writes without checking the step's lease. For a run pinned to
the records meter, save the priced tally plus compaction spend reported in the step result. The
gateway meter can pick up calls absent from the guest's reports. If an end-of-step read goes
unanswered, the last count stands. A gateway-metered task run waits for final reads of the sandboxes
it metered before it can end. If the gateway reports that a sandbox is gone, keep its last count.

Take the highest count per sandbox and subtract its baseline, the count from its run-start read or
zero. Add worker spend separately. The ledger replaces the total on a meter read, so a later read or
rebuild cannot add the same dollars again. For older task runs that still price records, count the
larger amount when a failure tally and a turn record describe the same spend.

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
the caller's budgets in one write transaction. A checked charge fails without a partial debit if a
budget is undefined or lacks room. A charge can fill a budget exactly.

The user's budget definitions take effect when nixie loads them, including raises and period
changes. A definition with a built-in budget's ID takes precedence. Paid tool charges use the tool's
day and month budget IDs. Feature budgets have reserved IDs. The ledger reads their current limits,
so a list cached for rule parsing cannot preserve an old limit.

Charge before making a direct paid tool call, and credit the charge when recording an error or
refusal without reported billing. Keep the charge when a throw leaves billing uncertain. An approved
paid tool rechecks room before the call and books billable spend with the result. That charge can
overdraw a budget that filled meanwhile because the provider may already have billed. Phone calls
charge their budgets per started minute and stop when the next minute cannot fit. See
[phone calls](../channels/calls.md).

## Lifts

A matching allow rule can lift the ask for spending when the charge fits its per-purchase cap. The
action queue charges the lift's budget in the same transaction that queues the action. If the budget
is missing or full, the user gets an approval request in place of a queued purchase, subject to an
earlier decline of the same action. When the queue finds an existing action for the call, it reuses
the action. A definite failure or a stop that cancels a pending action credits the charge. When the
outcome is unknown, keep the charge. Dropping an unknown action keeps the charge because the
purchase may have gone through. A purchase approved by the user stands outside the lift budget.

## Wallet and purchases

The wallet requires the vault for card secrets and the computer for checkout. A card's monthly
budget covers its lifted purchases. Forgetting the card takes its budget out of use. Wallet reads
show lift charges from the ledger and approved spend from purchase records, so the card's lift
balance cannot cap approved purchases. Forgetting a purchase erases its record's item text and keeps
its amounts.

The wallet prepares a payment from the live browser tab and binds the page address, origin, observed
total and card version to the call. It refuses an unusable amount, an unresolved card or tab, or a
non-dollar amount it cannot convert. Budget checks use the declared amount in US dollars, with a
conversion margin for other currencies. A lift needs an unlocked card, its own budget, a one-time
purchase, and a visible total that matches the declared amount and currency. For a locked card or a
repeating purchase, approval needs a fresh passkey tap.

The broker passes card values from the vault to the browser without exposing them to the assistant.
Before filling, the browser refuses a changed page, unsuitable card fields or a form action outside
the allowed origins. When preparation found a total, the browser guards the click against changes to
it. If the user approves a payment without a readable total, the browser has no bound amount to
check at the click. The payment refuses if the card version changes or nixie restarts and loses the
prepared checkout.

Record that submission may happen before sending the fill to the browser. After that record, a crash
or unclear result can leave a charge at the merchant, so the wallet refuses a retry of an unknown
outcome. A checkout still showing card fields, a bank check that times out, or a landing on another
origin leaves the outcome for the user to settle. If the user confirms or drops an unknown attempt
with a submission record, record the purchase if it is missing. If the user says it did not happen,
credit the lift charge without writing a purchase. See [actions](../core/actions.md) for how the
queue settles an unknown outcome.

After cancelling at the merchant, use the wallet to mark a repeating purchase cancelled. It refuses
to mark an unknown or one-time purchase.
