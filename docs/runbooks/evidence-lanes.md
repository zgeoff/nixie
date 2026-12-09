# Evidence lanes

Choose a check that covers the behaviour or state you need to verify for a nixie change. Run turns
on a test build or a preview. When you have approval to check a deployed release, follow the
[read-only production check procedure](../../.agents/skills/verify/references/prod-check.md).

1. Choose a check from the table below. Identify what a pass would show and where that evidence
   stops.
2. Run the check. For tests, follow the
   [project testing skill](../../.agents/skills/project-testing/SKILL.md#the-tests-for-your-change)
   for commands and prerequisites. For a preview turn,
   [attach to the preview and run the chat journey](../../.agents/skills/verify/SKILL.md#check-a-change).
   For an eval or production read, follow the linked procedure below. Count the check as a pass when
   the relevant test assertions hold or the result matches the procedure.
3. Report the check, its target and the result, including any failed or skipped cases. Use a passing
   case as evidence only for what it tested.

## Choose a check

| Check                                                                                       | What a pass shows                                                                                                                                                | Where the evidence stops                                    |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Static checks                                                                               | The change meets the type, lint, package boundary or documentation rules you checked.                                                                            | Runtime behaviour.                                          |
| Unit and heavy unit tests                                                                   | With the dependencies the test supplies, the code behaves as the test asserts. Heavy tests can exercise a real process, server or browser.                       | Interactions outside the test setup.                        |
| Related tests                                                                               | Every related unit test that ran passes.                                                                                                                         | Tests that did not run.                                     |
| End-to-end with a scripted model                                                            | The server behaves as asserted with scripted model replies and stand-ins for external services.                                                                  | Live model behaviour and deployment configuration.          |
| Crash recovery                                                                              | On restart after the tested interruption, the state and side effects match the test's expectations.                                                              | Other interruption points and host power loss.              |
| Browser tests                                                                               | In a browser, the code behaves as the test asserts. Web client route tests use stub API responses.                                                               | Integration with the full nixie server.                     |
| End-to-end browser tests                                                                    | The tested journey works in a browser against the nixie test build.                                                                                              | The journey on a deployed release.                          |
| Bundle tests                                                                                | The built program or bundle works in the tested cases.                                                                                                           | Deployment configuration.                                   |
| Agent SDK tests                                                                             | The SDK and guest behave as asserted with controlled model responses.                                                                                            | Compatibility with a live model API.                        |
| Live model API tests                                                                        | The tested Agent SDK contract holds against the selected model API.                                                                                              | Model behaviour outside the probes and full nixie journeys. |
| Imp tests                                                                                   | The tested guest paths work against a real imp daemon, including brokered model access in the conversation tests.                                                | Another host's setup.                                       |
| User namespace tests                                                                        | The shell guest runs commands with the tested isolation and proxy behaviour on a host that allows user namespaces.                                               | Hosts with different namespace support.                     |
| Restic tests                                                                                | The backup job handles the tested operations against real restic repositories.                                                                                   | Deployment repositories and credentials.                    |
| GPT-Live tests                                                                              | The live session's transcript contains the expected markers in order.                                                                                            | Exact wording and full nixie voice journeys.                |
| [Memory checker eval](memory-checker-eval.md)                                               | You measure how the checker prompt and selected model perform on a labelled set.                                                                                 | Results beyond that set.                                    |
| Saved memory checker reports                                                                | You verify that the reports match the current prompt and expected inputs, cover the labelled pairs at each declared repeat, and satisfy the verdict checks.      | A fresh model measurement.                                  |
| [Preview chat turn](../../.agents/skills/verify/references/feature-chat.md#how-to-drive-it) | You can send a message to the pull request's preview and see a reply in the browser.                                                                             | Production behaviour.                                       |
| [Production check](../../.agents/skills/verify/references/prod-check.md)                    | You verify the deployed version and readiness, find no errors in up to an hour of current container logs, and check conversation and task reads when configured. | The behaviour of a new turn.                                |
