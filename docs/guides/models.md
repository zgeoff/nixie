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

3. For the ChatGPT plan, use your passkey if prompted. Open the displayed address on any device.
   Sign in and type the code. nixie goes on by itself when you finish.
4. For the other providers, paste the token or key. If it expires, fill in "Last day it works, if it
   has one". Press "Save the key" and use your passkey.

Keep track of expiry dates yourself. When a transcript opens near the last day of the conversation
provider's key, nixie asks the assistant to warn you. The assistant may miss the warning, and nixie
skips providers used only for tasks or small requests.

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
- Under "Models that agents can choose", press "Add a model for agents" and name a model for use in
  [threads](threads.md#use-a-model-in-one-thread).
- For "Models that a task can ask for", press "Add a model for tasks", and choose a model that the
  assistant may pick for a task.

When a model stops working, such as after its key ends, the work waits. It goes on once you connect
the provider again or choose another model.

## Move model setup to Models

If nixie read a key file for a [supported provider](#connect-a-provider), remove that setup when you
upgrade.

1. Remove `model`, `model_api`, `model_base_url`, `model_credential`, `model_effort` and
   `model_key_path` from `config.yaml` or the Pulumi `settings`. Remove any matching environment
   variables. Remove the model key file mount from Compose or its entry from Pulumi `secretFiles`.
2. Finish the [Compose](compose.md#upgrade) or [Kubernetes](kubernetes.md#upgrade) upgrade.
3. Open "Models". If your provider is disconnected, [connect it](#connect-a-provider). If the
   conversation has no model selected, [choose one](#choose-what-runs-on-it).
