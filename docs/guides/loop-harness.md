# Move a role to the loop harness

Run the conversation, task and checker roles on the loop harness by pointing each role at a profile
with `harness: loop`. A profile with `harness: agent-sdk` or `harness: codex` keeps working as
before, so you can move one role at a time and move it back with the same edit. The
[loop harness design](../design/queue/loop-harness/README.md) covers how the harness runs a turn.

## Before you start

- nixie runs a release that serves roles on the loop harness, and its sandbox manifest holds the
  `loop` image. Every release's manifest holds it. nixie refuses to start when a role names a loop
  profile and the manifest lacks the image.
- You know the model's context window in tokens, from the provider's model list.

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
   each model call against its dollar limit by them, and leave them out when `config.yaml` has a
   `spendStop` section, which makes the model gateway price each request instead. A loop profile
   takes no `auth_header`. The profile's `api` and `plan_login` decide the header.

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

Supply the plan's token as you supply an API key: under `model_credentials.<name>` in the secrets
file, or as a secret that impd holds when the secrets file has no entry for it
([model credentials](../architecture/connectors/credentials.md#model-credentials)). Set
`plan_login: true`, so the broker sends the token as a bearer token:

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

The plan bills no tokens, but set `prices` as in [Move a role](#move-a-role), because a task counts
each model call against its dollar limit by them.

## Run a role on a ChatGPT plan login

A ChatGPT plan's requests go through the model gateway's plan route, which the
[ChatGPT plan login runbook](../runbooks/chatgpt-plan-login.md) sets up.

1. Do steps 1 to 5 of
   [Set up the plan route](../runbooks/chatgpt-plan-login.md#set-up-the-plan-route).

2. In step 6, add this profile in place of the one the runbook shows. Name the profile after the
   route, and add nothing to the secrets file for `deployment:<route>`:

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

3. Do step 7 of the runbook, which restarts the gateway and the nixie server.

   Expect: the route's status is `needs_login`.

4. Sign the route in, as [Sign the route in](../runbooks/chatgpt-plan-login.md#sign-the-route-in)
   says.

   Expect: the route's status is `active`.
