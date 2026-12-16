// A resource that adds each open and close to a shared list, so a test can read their order.
export function buildTestResource(name: string, events: string[], failOpen = false) {
  return {
    open: async () => {
      await Promise.resolve();

      if (failOpen) {
        throw new Error(`${name} failed to open`);
      }

      events.push(`open ${name}`);
    },
    close: () => {
      events.push(`close ${name}`);
    },
  };
}
