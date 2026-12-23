# 0066: Presence is opaque evidence from the transport

- Date: 2026-12-17
- Updated: 2026-12-23
- Decided by: the user
- Status: decided
- Not built yet: [Devices and taps](../design/core/devices-and-taps.md)

## Decision

Presence is proof from a transport that you are there, such as a passkey tap. The transport has the
devices service check the tap, which is bound to the digest of the parsed input. A checked tap
covers its session for ten minutes once its action commits. The kernel passes the evidence to the
policy and records it, and never reads it. A policy that needs presence denies with `canRetry` and a
detail, `{ level }`, that it shares with the transport. The client then asks for a tap and makes the
same request again.

The kernel accepts presence only on a capability bound to that presence's transport, and never from
operation input. In the standard distribution, widening access, or approving the assistant's
widening, needs a tap from the same session in the last ten minutes.

## Why

- Only the transport can verify a tap, so the proof belongs there.
- The kernel stays free of any one way to prove presence.
- Approving a widening needs the same tap as making the change yourself, so a question can't route
  around the tap.

## Rejected alternatives

| Option                                         | Why not                                                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| a ruling that asks for presence                | It adds a kind of ruling for one distribution's choice. A deny with a shared detail does the same job. |
| the kernel refusing an action without presence | The kernel would hold a consent choice.                                                                |
| rules that name you                            | Rules judge the assistant's actions. A rule that names you would make your own actions ask you.        |
