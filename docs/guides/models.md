# Connect a model

The assistant answers once nixie has a [sandbox host](sandbox-host.md) and a model. Connect a
provider in Tinker, then choose your models in Friends. You can connect several providers, and
choose different models for agents, threads and the line that shows what the assistant is doing.

## Connect a provider

1. In Tinker, open "Model providers" and press "Connect" beside the provider.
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
provider's key, nixie asks the assistant to warn you. The assistant may miss the warning.

On a plan, you pay one price for all your requests. The "Spending" page still shows list prices,
which you aren't charged.

## Choose what runs on it

In Friends, open "Models". Under "Default models", choose a model for each kind of work and press
"Use it". Agents use the new model on their next reply.

- Under **Conversation**, choose the model agents use when neither the thread nor the agent has a
  named choice.
- Under **Working updates**, choose a model to describe what the assistant is doing during a long
  turn. Leave it off to skip these updates.

Choose **Short** or **Long** under **Prompt cache preference**. Each provider decides how long it
can keep a prompt. If you see **Upstream provider**, you can choose one or let the provider pick.

Under **Agent and thread models**, press **Add a model for agents** and pick a model. Keep or edit
the suggested name, describe when to use it and press **Save model**. Choose it in an agent's
settings or [in one thread](threads.md#use-a-model-in-one-thread). The thread's choice takes
priority.

When a model stops working, such as after its key ends, the work waits. It goes on once you connect
the provider again or choose another model.

## Move model setup to Models

If nixie read a key file for a [supported provider](#connect-a-provider), remove that setup when you
upgrade.

1. Remove `model`, `model_api`, `model_base_url`, `model_credential`, `model_effort` and
   `model_key_path` from `config.yaml` or the Pulumi `settings`. Remove any matching environment
   variables. Remove the model key file mount from Compose or its entry from Pulumi `secretFiles`.
2. Finish the [Compose](compose.md#upgrade) or [Kubernetes](kubernetes.md#upgrade) upgrade.
3. Open "Model providers" in Tinker. If your provider is disconnected,
   [connect it](#connect-a-provider). If the conversation has no model selected,
   [choose one](#choose-what-runs-on-it).
