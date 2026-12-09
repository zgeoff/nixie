# Cutting over to the full decision point

Run these steps once on each deployment that upgrades to the release that puts the full
[decision point](../architecture/policy/decision-point.md) in force. Before the release, the fixed
read-only rule allowed reads, fetches and notes and denied everything else. After it, a call passes
only when a rule in your definitions allows it, a place at a level that allows it covers each
destination, or you asked for it in typed words. A call that none of these covers asks.

1. Copy `deploy/compose/definitions/rules/starter.yaml` into the `rules/` folder of your definitions
   repository, and set `format: 4` in `nixie.yaml`. The file keeps the rules you edit.
2. Start the new release. Expect: the first seed applies every starter rule at once, and
   `nixie rules list` shows each one. Without them, the start log holds `policy.no_rules_in_force`
   and every call that you did not ask for in typed words waits for approval.

3. Mark each destination that nixie may send to as a known place. A known place passes the
   destination check, and the starter rule for sends then allows the call.

   ```bash
   nixie places mark-known <destination> --name <name>
   ```

   Expect: `nixie places list` shows the place. A destination you typed in your message needs no
   mark.

Answer a call that asks with `nixie proposals approve <shortID>`, as the
[answer to a proposal](../architecture/policy/approvals.md#answers-and-retries) describes.

Settings: `policy.consent.link_max_age`, in hours, sets how old a message that a task passed on may
be and still count as your consent. It defaults to 24.
