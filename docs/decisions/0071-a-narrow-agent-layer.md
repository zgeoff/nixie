# 0071: A narrow agent layer in the core tier

- Date: 2026-12-17
- Decided by: the user
- Status: decided

## Decision

A core-tier agent package holds only the contracts that many features implement and the model loop
consumes: threads, context sources, tool instructions, delivery and wake, the journal port and the
harness contract. Each harness is an adapter that implements that contract. The model loop is a
feature, one implementation of those contracts. Tool definitions come from the operations, dispatch
goes through a capability, and the layer holds no roles. Tool instructions name operations, never
tool names.

## Why

- A contract that many features plug into drifts when each side declares its own copy. v2's tool
  spec had a copy in each of 7 packages, and one copy lost a field (counted 2026-12).
- A loop you can replace needs a contract that no one loop owns.

## Rejected alternatives

| Option                                          | Why not                                                                               |
| ----------------------------------------------- | ------------------------------------------------------------------------------------- |
| ports declared only by each consumer            | The copies drift, as the tool spec did.                                               |
| a loop that owns tool specs, dispatch and roles | Operations and capabilities already hold those, so the loop would keep a second copy. |
