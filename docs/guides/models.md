# Connect a model

The assistant answers once nixie has a [sandbox host](sandbox-host.md) and a model. Connect a
provider on the "Models" page, then choose what runs on it. You can connect several providers, and
choose a different model for the conversation, for tasks and for small requests.

## Connect a provider

1. On the "Models" page, press "Connect" beside the provider.
2. Get what the form asks for:

   | Provider      | What to bring                                                             |
   | ------------- | ------------------------------------------------------------------------- |
   | Claude plan   | the token that `claude setup-token` prints on a computer with Claude Code |
   | ChatGPT plan  | nothing: the page shows an address and a code to type there               |
   | Anthropic API | an API key from the Claude Console                                        |
   | OpenAI API    | an API key from OpenAI's platform settings                                |
   | OpenRouter    | a key from OpenRouter's settings                                          |

3. Paste the token or key. If it expires, fill in "Last day it works, if it has one".
4. Press "Save the key", and use your passkey.

When a transcript opens near the last day of the conversation provider's key, nixie asks the
assistant to warn you. Keep track of expiry dates yourself. The assistant may miss the warning, and
nixie skips providers used only for tasks or small requests.

For the ChatGPT plan, open the address on any device, sign in and type the code. nixie goes on by
itself when you finish.

On a plan, you pay one price for all your requests. The "Spending" page still shows list prices,
which you aren't charged.

## Choose what runs on it

Under "What runs on them", choose a model for each kind of work, and press "Use it". A new choice
counts from the next turn.

- For "Conversation", choose the model that answers you.
- For "Tasks", choose the model for work in the background. Until you choose one, tasks use the
  conversation's.
- For "Small requests", choose a small, cheap model to write the line saying what the assistant is
  doing during a long turn. Until you choose one, no line shows.
- For "Models that a task can ask for", press "Add a model for tasks", and choose a model that the
  assistant may pick for a task.

When a model stops working, such as after its key ends, the work waits. It goes on once you connect
the provider again or choose another model.

## Use a model server of your own

nixie can call a server that speaks Anthropic's Messages API or OpenAI's Responses API.

1. Add the server to `home_models` in `config.yaml`:

   ```yaml
   home_models:
     - id: shed
       name: Shed server
       api: openai-responses
       base_url: https://models.example.com/v1
       model: <model_name>
       context_window: 131072
       key_path: /run/secrets/shed-key
   ```

   `context_window` is how many tokens the model holds. Leave out `key_path` when the server needs
   no key. Add `sees_pictures: true` when the model reads pictures.

   On Kubernetes, put `home_models` in the `settings` of the [component](kubernetes.md#install).
   Leave `key_path` out of the entry, and put the key in `secretFiles`, named by the server's ID:
   `secretFiles: { 'home_models.shed.key_path': config.requireSecret('shedKey') }`.

2. When the server's address is private, add `within` with the one network it is in, such as
   `within: 192.0.2.20/32`. When the server is on nixie's own host, list its origin in
   `local_origins` instead.
3. Start nixie again, as [Change a setting or a secret](compose.md#change-a-setting-or-a-secret)
   says. On Kubernetes, run `pulumi up`.

Expect: the server by its name on the "Models" page. Use HTTPS when the server takes a key, because
anyone on the network can read a key sent over plain HTTP.
