export interface V1ServerFixture {
  readonly serverID: string;
  readonly state?: 'held' | 'added' | 'removed';
  readonly url?: string | null;
  readonly scope?: string;
  readonly privateRange?: string;

  // The sequence of the v1 record that changed the server last.
  readonly sequence?: number;
}

// The SQL that gives a v1 database the servers and one tool of each, as v1 left them.
export function buildV1ServerSQL(servers: readonly V1ServerFixture[]): readonly string[] {
  return [
    `create table mcp_servers (server_id text primary key, state text not null, url text, client_id text, scope text, trusted integer, private_range text, requested text, proposal_id text, client_credential_id text, grant_credential_id text, grant_binding text, updated_sequence integer not null) strict`,
    `create table mcp_tools (tool text primary key, server_id text not null, pinned_hash text, latest_hash text not null, state text not null, hidden_reason text, proposal_id text, updated_sequence integer not null) strict`,
    `create table mcp_tool_forms (hash text primary key, listed_seq integer not null) strict`,
    ...servers.flatMap((server) => {
      const url = server.url === undefined ? `https://${server.serverID}.example/mcp` : server.url;
      const range = server.privateRange ?? null;

      return [
        `insert into mcp_servers values ('${server.serverID}', '${server.state ?? 'added'}', ${toSQL(url)}, 'nixie-${server.serverID}', '${server.scope ?? 'trees.read'}', null, ${toSQL(range)}, null, null, null, null, null, ${String(server.sequence ?? 1)})`,
        `insert into mcp_tools values ('${server.serverID}.count', '${server.serverID}', 'h1', 'h1', 'exposed', null, null, 1)`,
      ];
    }),
  ];
}

function toSQL(text: string | null): string {
  return text === null ? 'null' : `'${text}'`;
}
