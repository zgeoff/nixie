# Move a role to the loop harness

Run the conversation, task and checker roles on the loop harness by pointing each role at a profile
with `harness: loop`. A profile with `harness: agent-sdk` or `harness: codex` keeps working as
before, so you can move a role and move it back with the same edit. A role you leave unset under
`models.roles` runs on the conversation's profile, so to move one role alone, set each of the others
to its own profile first. To see how the harness runs a turn, read the
[loop harness design](../design/queue/loop-harness/README.md).

## Before you start

- Run a nixie release whose notes say it serves roles on the loop harness. An earlier release
  refuses to start when a role names a loop profile.
- When you write the sandbox manifest yourself, add the `loop` image to it. The manifest of each
  release holds the image. nixie refuses to start when a role names a loop profile and the manifest
  lacks the image.
- Find the model's context window in tokens, in the provider's model list.
- Set a spending limit on the API key or the plan itself. nixie stops a task once a model call takes
  it past its dollar limit
  ([task run allowance](../architecture/policy/spending.md#task-run-allowance)), so the last call
  can go a little over, and a task can start with no limit. nixie sets no limit on what a
  conversation or a check spends. The provider's limit caps those, and so does a limit you set on a
  model gateway route when the requests go through the gateway.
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

To move a role back, point it at its earlier profile and restart the nixie server.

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

Send a ChatGPT plan's requests through the model gateway's plan route, which you set up with the
[ChatGPT plan login runbook](../runbooks/chatgpt-plan-login.md).

1. Do steps 1 to 5 of
   [Set up the plan route](../runbooks/chatgpt-plan-login.md#set-up-the-plan-route).

2. In step 6, add this profile in place of the runbook's profile. Name the profile after the route,
   and add nothing to the secrets file for `deployment:<route>`:

   ```yaml
   models:
     profiles:
       <route>:
         harness: loop
         api: openai-responses
         base_url: https://chatgpt.com
         credential: deployment:<route>
         plan_login: true
         model: <model>
         effort: low
         context_window: <context_window>
   ```

   Set no `prices` on this profile: a plan route needs the `spendStop` section, and with it the
   model gateway prices each request from the route's `prices`. nixie refuses a ChatGPT plan profile
   whose `base_url` is not `https://chatgpt.com`.

3. Restart the gateway and the nixie server, following step 7 of the runbook.

   Expect: the route's status is `needs_login`.

4. Sign the route in, following
   [Sign the route in](../runbooks/chatgpt-plan-login.md#sign-the-route-in).

   Expect: the route's status is `active`.

5. Point a role at the profile and restart, following steps 2 to 4 of [Move a role](#move-a-role).
