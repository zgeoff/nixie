# Move a role to the loop harness

Run the conversation and task roles on the loop harness by pointing each role at a profile with
`harness: loop`. Keep voice calls on `harness: agent-sdk`. Any role you leave unset under
`models.roles` uses the conversation's profile. To move only one role, give each other role its own
profile first. To see how the harness runs a turn, read the
[loop harness design](../design/queue/loop-harness/README.md).

## Before you start

- Replace every `harness: codex` profile before you restart nixie, even if no role uses it. Set
  `harness: loop`, `api: openai-responses` and `context_window`. For a ChatGPT plan, replace
  `chatgpt_login` with `plan_login: true`. For an API key, omit both login keys.
- Run a nixie release whose notes say it serves roles on the loop harness. An earlier release
  refuses to start when a role names a loop profile.
- If you write your own sandbox manifest, remove the `codex` key and include the `loop` image. nixie
  refuses to start with an unknown key or a missing image for a role.
- Find the model's context window in tokens, in the provider's model list.
- Set a spending limit on the API key or the plan itself. nixie stops a task once a model call takes
  it past its dollar limit
  ([task run allowance](../architecture/policy/spending.md#task-run-allowance)), so the last call
  can go a little over, and a task can start with no limit. nixie sets no limit on what a
  conversation spends. The provider's limit covers conversations. A
  [gateway limit](../architecture/policy/model-gateway.md#spending-counters) can stop later requests
  once the gateway records the spend.
- The loop harness has run in a real sandbox on a Claude plan login and a ChatGPT plan login, and on
  neither an Anthropic nor an OpenAI API key ([Linear](https://linear.app/zgeoff/issue/GEO-2979)).
  When a model on a key calls tools wrongly, set `tool_search: false` on the profile, which loads
  every tool and offers no search.

## Move a role

1. In `config.yaml`, add a profile under `models.profiles` with `harness: loop`. Set `api` to
   `anthropic-messages` for a Claude model, or to `openai-responses` for an OpenAI model:

   ```yaml
   models:
     profiles:
       chat-loop:
         harness: loop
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

   Set `prices` to the model's API prices in US dollars per million tokens, because a task counts
   each model call against its dollar limit by them. Leave them out when `config.yaml` has a
   `spendStop` section, because the model gateway then prices each request. A loop profile takes no
   `auth_header`. The header follows from the profile's `api` and `plan_login`.

2. Point the role at the new profile under `models.roles`, such as `conversation: chat-loop`.

3. When you move `conversation`, set `roles.call` to a profile with `harness: agent-sdk`. A role you
   leave unset runs on the conversation's profile, and the loop harness serves no call role.

   ```yaml
   models:
     roles:
       conversation: chat-loop
       call: chat
   ```

4. Restart the nixie server.

   Expect: nixie starts. When a role names a profile that cannot serve it, nixie refuses to start,
   and the message names the role and the profile.

To move a role back to the Agent SDK, point it at an Agent SDK profile and restart nixie.

## Run a role on a Claude plan login

1. Supply the plan's token as you supply an API key
   ([model credentials](../architecture/connectors/credentials.md#model-credentials)). Without a
   `spendStop` section, put it under `model_credentials.<name>` in the secrets file, or leave the
   secrets file without an entry and let impd hold it as a secret. With a `spendStop` section, let
   impd hold it, because nixie then refuses to start when the secrets file has a `model_credentials`
   entry.

2. Add a profile with `plan_login: true`, so the broker sends the token as a bearer token:

   ```yaml
   models:
     profiles:
       claude-plan:
         harness: loop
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

   The plan bills no tokens. Without a `spendStop` section, set `prices` all the same, because a
   task counts each model call against its dollar limit by them. With a `spendStop` section, set
   none.

3. Point a role at the profile and restart, following steps 2 to 4 of [Move a role](#move-a-role).

## Run a role on a ChatGPT plan login

Follow the [ChatGPT plan login runbook](../runbooks/chatgpt-plan-login.md) to configure the gateway
route, add the loop profile and sign in. Once the gateway reports the route as `active`, follow
steps 2 to 4 of [Move a role](#move-a-role).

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
