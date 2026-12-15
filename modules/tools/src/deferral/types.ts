export interface ToolGroupContext {
  readonly featureGroups?: readonly ToolGroup[];
  readonly ownerName: string;

  // the one-line description that the config gives each MCP server, by server ID
  readonly serverDescriptions: Readonly<Record<string, string>>;
}

export interface ToolGroupLine {
  readonly id: string;

  // what the group is for, as a sentence fragment that follows the group's ID
  readonly text: string;
}

export interface ToolGroup {
  readonly id: string;

  // A name that ends with a dot is a prefix, and any other name is an exact tool name.
  readonly names: readonly string[];
  readonly buildText: (ownerName: string) => string;
}
