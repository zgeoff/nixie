# Change the decision point

When you change tool policy, use the [decision point](../architecture/policy/decision-point.md) to
trace the affected call. Check the verdict with the shipped starter rules. If the change affects
what a rule or mandate approval permits, check the decision before and after approval.

1. When you update a tool's effect declaration, follow the
   [tool registry](../architecture/connectors/tool-calls.md#registry). For a new effect, define what
   the effect means for tools that declare it. Decide whether nixie must ask for approval and
   whether nixie must queue the calls. Decide whether the place rules `place-read` and `place-act`
   may cover the calls: `place-act` covers every effect but the ones it leaves out. If the new
   effect needs starter rules, update them. For a rule change, check
   [rule matching](../architecture/policy/rules.md#matching-calls).
2. Update the scripted calls that cover the change. If you need to add or change a tool declaration
   for a scenario, do it in the scenario itself. If you reorder checks, test a call that would get a
   different verdict if they ran in the wrong order.
3. Run the scenario tests from the repository root.

   ```bash
   bun run test modules/policy/src/test-utils/read-scenario-runner.test.ts
   ```

   Expect the tests to pass. For each scripted call, check the outcome, the stage where nixie made
   the decision, and any reported cause against what you intended.

4. If the change affects policy after a rule or mandate approval, run the approval tests from the
   repository root.

   ```bash
   bun run test modules/api/src/proposal/build-proposal-core-deps.test.ts modules/api/src/proposal/run-mandate-proposal-answer.test.ts
   ```

   In the scripted rule and mandate scenarios, expect nixie to ask before approval. After rule
   approval, expect nixie to allow the matching call and ask about the other. After mandate
   approval, expect nixie to allow the invites before expiry and ask again afterward.
