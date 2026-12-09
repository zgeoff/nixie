# Evidence lanes

To verify a nixie change, choose a check that covers the behaviour or state you need to show. Run
turns on a test build or a preview. When you have approval to check a deployed release, follow the
[read-only production check procedure](../../.agents/skills/verify/references/prod-check.md).

1. Choose a check from the table below. Identify what a pass would show and where that evidence
   stops.
2. Run the check. For tests, follow the
   [project testing skill](../../.agents/skills/project-testing/SKILL.md#the-tests-for-your-change)
   for commands and prerequisites. For a preview turn,
   [attach to the preview and run the chat journey](../../.agents/skills/verify/SKILL.md#check-a-change).
   For an eval or production read, follow the linked procedure below. For a pass, expect the
   relevant test assertions to hold or the result to match the procedure.
3. Report the check, its target and the result, including any failed or skipped cases. Use a passing
   case as evidence only for what it tested.

## Choose a check

| Check                                                                                    | What a pass shows                                                                                                                           | Where the evidence stops                                    |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Static checks                                                                            | The change meets the type, lint, package boundary or documentation rules you checked.                                                       | Runtime behaviour.                                          |
| Unit and heavy unit tests                                                                | The tested code behaves as asserted with the dependencies supplied by the test. Heavy tests can exercise a real process, server or browser. | Interactions outside the test setup.                        |
| Related tests                                                                            | The selected unit tests pass for the changed files.                                                                                         | Tests outside the selection.                                |
| End-to-end with a scripted model                                                         | The server, event log and tools work together for the tested scenario with scripted model replies and stand-ins for external services.      | Live model behaviour and deployment configuration.          |
| Crash recovery                                                                           | On restart after the tested interruption, the state and side effects match the test's expectations.                                         | Other interruption points and host power loss.              |
| Browser tests                                                                            | The built web client behaves as asserted in a browser. Tests that need API responses use a stub.                                            | Integration with the nixie server.                          |
| End-to-end browser tests                                                                 | The tested journey works in a browser against the nixie test build.                                                                         | The journey on a deployed release.                          |
| Bundle tests                                                                             | The built program or bundle works for the cases the test exercises.                                                                         | Deployment configuration.                                   |
| Agent SDK tests                                                                          | The SDK and guest behave as asserted with controlled model responses.                                                                       | Compatibility with a live model API.                        |
| Live model API tests                                                                     | The tested Agent SDK contract holds against the selected model API.                                                                         | Model behaviour outside the probes and full nixie journeys. |
| Imp tests                                                                                | The tested guest paths work against a real imp daemon, including brokered model access in the conversation tests.                           | Another host's setup.                                       |
| User namespace tests                                                                     | The shell guest runs commands with the tested isolation and proxy behaviour on a host that allows user namespaces.                          | Hosts with different namespace support.                     |
| Restic tests                                                                             | The backup job handles the tested operations against real restic repositories.                                                              | Deployment repositories and credentials.                    |
| GPT-Live tests                                                                           | GPT-Live speaks the tested answer in a live session, with the expected markers in transcript order.                                         | A full nixie voice journey.                                 |
| [Memory checker eval](memory-checker-eval.md)                                            | You measure how the checker prompt and selected model perform on a labelled set.                                                            | Results beyond that set.                                    |
| Saved memory checker reports                                                             | The reports match the current prompt and expected inputs, include every planned call and record verdicts that satisfy the tests.            | A fresh model measurement.                                  |
| [Preview chat turn](../../.agents/skills/verify/references/feature-chat-turn.md#journey) | You can send a message to the pull request's preview and see a reply in the browser.                                                        | Production behaviour.                                       |
| [Production check](../../.agents/skills/verify/references/prod-check.md)                 | You can verify the deployed version, readiness and recent error logs, and check conversation and task reads when configured.                | The behaviour of a new turn.                                |
