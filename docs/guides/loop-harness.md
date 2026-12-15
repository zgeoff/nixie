# Configure model profiles

Choose a profile for the conversation and one for tasks. Each request runs in the
[loop guest](../architecture/core/loop-guest.md). Configure [voice calls](voice-calls.md)
separately.

## Before you start

- Remove `harness`, `auth_header`, `outside_claude` and `context_tokens` from every profile. Set
  `api` for each profile as shown below. Set `context_window` in tokens even if the profile had no
  cap. Use the provider's window or a smaller value to compact earlier.
- For a Claude or ChatGPT plan, set `plan_login: true`. Remove `chatgpt_login`.
- Remove `models.roles.call` and any profile only that role used. Replace the old voice section when
  you [set up voice calls](voice-calls.md).
- Replace the `conversation` and `codex` sandbox images with the `loop` image from the server
  release.
- Set a spending limit on the API key or the plan itself. nixie stops a task once a model call takes
  it past its dollar limit
  ([task run allowance](../architecture/policy/spending.md#task-run-allowance)), so the last call
  can go a little over, and a task can start with no limit. nixie sets no limit on what a
  conversation spends. The provider's limit covers conversations. A
  [gateway limit](../architecture/policy/model-gateway.md#spending-counters) can stop later requests
  once the gateway records the spend.
- If a model using an API key calls tools incorrectly, set `tool_search: false` in its profile. The
  model then receives every tool without a search option.

## Move a role

1. In `config.yaml`, add a profile under `models.profiles`. Set `api` to `anthropic-messages` for a
   Claude model, or to `openai-responses` for an OpenAI model.

   ```yaml
   models:
     profiles:
       chat-loop:
         api: anthropic-messages
         base_url: https://api.anthropic.com
         credential: deployment:anthropic
         model: <model>
         effort: medium
         context_window: <context_window>
         prices:
           input: 4
           cache_write: 5
           cache_write_1h: 8
           cached_input: 0.2
           output: 20
   ```

   Set `prices` to the model's API rates in US dollars per million tokens. Nixie uses those rates to
   count each call against the task's dollar limit. If `config.yaml` has a `spendStop` section, omit
   `prices` because the model gateway prices each request.

   Register the [model credential](../architecture/connectors/credentials.md#model-credentials) in
   the broker when using `spendStop`. Otherwise, put it under `model_credentials` in the secrets
   file or register it in the broker. For an OpenAI key, use `openai-responses`,
   `https://api.openai.com/v1` and the reference to that key. For an OpenRouter key, use
   `anthropic-messages`, `https://openrouter.ai/api` and the reference to the OpenRouter key. When
   using a gateway, put any API path on its upstream and use only the origin in the profile.

   Set `provider_pin` to the OpenRouter endpoint identifier, not its URL. The
   [Messages adapter](../architecture/core/loop-guest.md#credentials-and-adapters) uses a bearer
   credential and disables provider fallback. Leave `plan_login` off. For pinned profiles, omit
   `tool_search` or set it to false so the first request includes every tool schema.

2. Point the role at the new profile under `models.roles`, such as `conversation: chat-loop`.

3. Restart nixie. Expect the server to become ready. Send a message or start a task on the changed
   role and expect a reply or a tool call. If startup fails, check the profile and sandbox manifest
   against the error. If the first request fails, check the model ID, API and credential.

To inspect a turn in the conversation, use **Show what the model was sent**. Look for events such as
`request_ended` in the step details. You cannot tell which input the provider received from the
event name alone.

## Show what the assistant is working on

Choose a profile you trust with the assistant’s persona and recent tool inputs and results. Even
after nixie removes known secrets, the provider can see personal details.

To show a short line beside the spinner during longer turns, add `activity` to `models.roles`.
Restart nixie. In this example, `brief` is an existing profile.

```yaml
models:
  roles:
    conversation: main
    activity: brief
```

Keep a conversation or task open while the assistant uses tools. After six seconds you might see
_Looking for a quiet campsite…_ beside the spinner. The model can guess wrong. Expand the steps to
see what happened.

For each update, nixie sends a separate model request. The request counts against shared provider
limits without using the task’s allowance. Omit `activity` to skip those requests and show only the
spinner.

## Run a role on a Claude plan login

1. Supply the plan's token as you supply an API key
   ([model credentials](../architecture/connectors/credentials.md#model-credentials)). Without a
   `spendStop` section, put it under `model_credentials.<name>` in the secrets file, or leave the
   secrets file without an entry and let impd hold it as a secret. With a `spendStop` section, let
   impd hold it, because nixie then refuses to start when the secrets file has a `model_credentials`
   entry.

2. Add a profile with `plan_login: true`, so the broker sends the token as a bearer token.

   ```yaml
   models:
     profiles:
       claude-plan:
         api: anthropic-messages
         base_url: https://api.anthropic.com
         credential: deployment:claude-plan
         plan_login: true
         model: <model>
         effort: medium
         context_window: <context_window>
         prices:
           input: 4
           cache_write: 5
           cache_write_1h: 8
           cached_input: 0.2
           output: 20
   ```

   Without `spendStop`, enter each rate in `prices` so nixie can count the request against the
   task's dollar limit even on a plan. With `spendStop`, omit `prices`.

3. Point a role at the profile and restart, following steps 2 and 3 of [Move a role](#move-a-role).

## Run a role on a ChatGPT plan login

Follow the [ChatGPT plan login runbook](../runbooks/chatgpt-plan-login.md) to configure the gateway
route, add the loop profile and sign in. Once the gateway reports the route as `active`, follow
steps 2 and 3 of [Move a role](#move-a-role).

## Wake the conversation after a quiet spell

With the conversation on the loop harness, you can give the assistant a turn even when nothing else
wakes it. Each wake uses a model request, even if the assistant stays silent. The clock is off by
default.

To wake the assistant after 15 minutes of inactivity, add this top-level section to `config.yaml`
and restart nixie.

```yaml
conversation:
  wake_after: 15m
```

Each time the assistant finishes a conversation turn, the wait starts again. When only the clock
wakes the assistant, nixie sends your local time, such as `It's 14:45.`, without any suggested
memories. If the assistant only ends the turn silently, nixie keeps the turn in the log and leaves
it out of the transcript.

To turn the clock off, remove `wake_after` and restart nixie.
