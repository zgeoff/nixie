# Change the decision point

When you change a tool, effect, starter rule or evaluation stage, use the
[decision point](../architecture/policy/decision-point.md) to trace the affected call. Check the
verdict with the shipped starter rules. If the change affects what a rule or mandate approval
permits, check the decision before and after approval.

1. For a tool change, follow the [tool registry](../architecture/connectors/tool-calls.md#registry)
   when updating the tool's effect declaration. For a new effect, define what the effect means for
   tools that declare it. Decide whether nixie must ask for approval, queue the call or require
   authority beyond place trust. If the new effect needs starter rules, update them. For a rule
   change, check [rule matching](../architecture/policy/rules.md#matching-calls).
2. Update the scripted calls that cover the change. If a scenario needs a new or changed tool
   declaration, update the scenario's own declaration. If you reorder checks, test a call that would
   get a different verdict if they ran in the wrong order.
3. Run the scenario tests from the repository root.

   ```bash
   bun run test modules/policy/src/test-utils/read-scenario-runner.test.ts
   ```

   Expect the tests to pass with the intended outcome, deciding stage and any reported cause for
   each scripted call.

4. If the change affects policy after a rule or mandate approval, run the approval tests from the
   repository root.

   ```bash
   bun run test modules/api/src/proposal/build-proposal-core-deps.test.ts modules/api/src/proposal/run-mandate-proposal-answer.test.ts
   ```

   In both tests, expect nixie to ask before approval. After approval, expect nixie to allow the
   call covered by the rule and still ask about the other call. Expect nixie to allow calls covered
   by the mandate until the mandate expires, then ask again.
