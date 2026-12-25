interface ScriptedModelFacts {
  readonly contextWindow: number;
  readonly canLoadTools: boolean;
}

// The model that a scripted provider answers for, ready to work.
export function buildScriptedModel(facts: ScriptedModelFacts) {
  return {
    kind: 'ready' as const,
    provider: 'orchard',
    choice: { provider: 'orchard', model: 'orchard-large', effort: 'medium' as const },
    isPriced: true,
    profile: null,
    model: 'orchard-large',
    ...facts,
    reaches: [{ origin: 'https://models.orchard.test' }],
    send: () => Promise.reject(new Error('the scripted model sends nothing')),
  };
}
