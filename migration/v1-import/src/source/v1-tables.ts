// Every table of v1's nixie.db at schema 133 and where its rows go. Only a `feature` table needs an
// importer; `no-feature-yet` rows wait in the v1 source until v2 has the feature.
export type V1TableHome =
  | { readonly kind: 'feature'; readonly feature: string }
  | { readonly kind: 'derived'; readonly reason: string }
  | { readonly kind: 'no-feature-yet'; readonly feature: string }
  | { readonly kind: 'not-supported'; readonly feature: string; readonly reason: string }
  | { readonly kind: 'lapsed'; readonly reason: string };

export const v1Tables: ReadonlyMap<string, V1TableHome> = new Map<string, V1TableHome>([
  ['actions', { kind: 'feature', feature: 'history' }],
  [
    'backup_notices',
    { kind: 'lapsed', reason: 'what v1 said about its own backups, which stay where they are' },
  ],
  [
    'backup_sets',
    {
      kind: 'lapsed',
      reason: 'the list of v1 backups, which v2 can not open; they stay where they are',
    },
  ],
  [
    'budget_charges',
    {
      kind: 'lapsed',
      reason: 'v1 counts of what was spent; in v2 each period starts from nothing',
    },
  ],
  ['budgets_in_force', { kind: 'feature', feature: 'spending' }],
  ['call_do_not_disturb', { kind: 'feature', feature: 'calls' }],
  [
    'calls',
    { kind: 'derived', reason: 'v1 list of its calls, whose records come across as history' },
  ],
  [
    'client_actions',
    {
      kind: 'not-supported',
      feature: 'sign-in',
      reason: 'v1 answers kept for a browser that asks twice; each browser signs in once more',
    },
  ],
  [
    'client_locks',
    {
      kind: 'not-supported',
      feature: 'sign-in',
      reason: 'the lock of each v1 sign-in, which ends with it; each browser signs in once more',
    },
  ],
  ['closed_rule_proposals', { kind: 'feature', feature: 'rules' }],
  ['code_file_sends', { kind: 'feature', feature: 'code' }],
  ['code_files', { kind: 'feature', feature: 'code' }],
  ['coding_session_ids', { kind: 'feature', feature: 'coding' }],
  ['coding_sessions', { kind: 'feature', feature: 'coding' }],
  ['coding_start_cursors', { kind: 'feature', feature: 'coding' }],
  ['connection_addresses', { kind: 'feature', feature: 'google' }],
  ['connections', { kind: 'feature', feature: 'google' }],
  [
    'consent_requests',
    {
      kind: 'lapsed',
      reason: 'v1 sign-ins that nobody finished; each lapses 10 minutes after it starts',
    },
  ],
  ['definition_rules', { kind: 'feature', feature: 'rules' }],
  ['definition_seeds', { kind: 'feature', feature: 'skills' }],
  ['definition_snapshots', { kind: 'feature', feature: 'skills' }],
  ['device_content_copies', { kind: 'feature', feature: 'wall screens' }],
  ['device_layouts', { kind: 'feature', feature: 'wall screens' }],
  ['device_packages', { kind: 'feature', feature: 'wall screens' }],
  ['device_regions', { kind: 'feature', feature: 'wall screens' }],
  ['device_saved_layouts', { kind: 'feature', feature: 'wall screens' }],
  ['device_widgets', { kind: 'feature', feature: 'wall screens' }],
  ['devices', { kind: 'feature', feature: 'wall screens' }],
  [
    'enrolment_codes',
    { kind: 'lapsed', reason: 'v1 enrolment codes lapse 15 minutes after they are issued' },
  ],
  ['expired_keys', { kind: 'feature', feature: 'history' }],
  [
    'identities',
    {
      kind: 'not-supported',
      feature: 'sign-in',
      reason: 'v1 sign-ins, which belong to the old server; each browser signs in once more',
    },
  ],
  ['images', { kind: 'feature', feature: 'images' }],
  [
    'key_marks',
    { kind: 'derived', reason: 'v1 key checkpoints after erasure; the forgotten keys are gone' },
  ],
  ['leases', { kind: 'derived', reason: 'v1 worker leases, held only while v1 runs' }],
  [
    'legacy_charge_kinds',
    {
      kind: 'lapsed',
      reason: 'v1 counts of what was spent; in v2 each period starts from nothing',
    },
  ],
  ['locked_wrappers', { kind: 'feature', feature: 'vault' }],
  ['mail_messages', { kind: 'feature', feature: 'mail' }],
  ['mcp_servers', { kind: 'feature', feature: 'MCP' }],
  [
    'mcp_tool_forms',
    { kind: 'derived', reason: 'v2 lists the tools of each server again once you sign in to it' },
  ],
  [
    'mcp_tools',
    { kind: 'derived', reason: 'v2 lists the tools of each server again once you sign in to it' },
  ],
  ['memory_change_notices', { kind: 'feature', feature: 'memory' }],
  ['memory_evidence_purges', { kind: 'feature', feature: 'memory' }],
  ['memory_forgotten_evidence', { kind: 'feature', feature: 'memory' }],
  ['memory_item_keys', { kind: 'feature', feature: 'memory' }],
  ['memory_items', { kind: 'feature', feature: 'memory' }],
  ['memory_labels', { kind: 'feature', feature: 'memory' }],
  ['memory_notice_entries', { kind: 'feature', feature: 'memory' }],
  ['memory_proposal_merges', { kind: 'feature', feature: 'memory' }],
  ['memory_proposals', { kind: 'feature', feature: 'memory' }],
  ['memory_versions', { kind: 'feature', feature: 'memory' }],
  ['moment_links', { kind: 'feature', feature: 'moments' }],
  ['moment_reflections', { kind: 'feature', feature: 'moments' }],
  [
    'moment_texts',
    {
      kind: 'derived',
      reason: "v1's list of the records with a moment's words; the import reads the records",
    },
  ],
  ['moments', { kind: 'feature', feature: 'moments' }],
  ['nixie_pause', { kind: 'feature', feature: 'history' }],
  ['notebook_links', { kind: 'feature', feature: 'notebook' }],
  ['notebook_notes', { kind: 'feature', feature: 'notebook' }],
  ['notebook_versions', { kind: 'feature', feature: 'notebook' }],
  ['oauth_clients', { kind: 'feature', feature: 'google' }],
  ['passkeys', { kind: 'feature', feature: 'devices' }],
  [
    'pause_exemptions',
    { kind: 'lapsed', reason: 'what a v1 pause let through; the import reads no paused v1' },
  ],
  ['personas', { kind: 'feature', feature: 'instructions' }],
  ['phone_send_claims', { kind: 'feature', feature: 'texts' }],
  ['phone_texts', { kind: 'feature', feature: 'texts' }],
  ['place_removals', { kind: 'feature', feature: 'places' }],
  ['places', { kind: 'feature', feature: 'places' }],
  ['project_blobs', { kind: 'feature', feature: 'wall screens' }],
  ['project_copies', { kind: 'feature', feature: 'wall screens' }],
  ['project_pending', { kind: 'feature', feature: 'wall screens' }],
  ['project_pins', { kind: 'feature', feature: 'wall screens' }],
  ['project_revisions', { kind: 'feature', feature: 'wall screens' }],
  ['project_versions', { kind: 'feature', feature: 'wall screens' }],
  [
    'projection_changes',
    { kind: 'derived', reason: "v1 readers' change feed; v2 projections keep their own" },
  ],
  ['projects', { kind: 'feature', feature: 'wall screens' }],
  ['prompt_approvals', { kind: 'feature', feature: 'instructions' }],
  ['prompt_export_attempts', { kind: 'feature', feature: 'instructions' }],
  ['prompt_exports', { kind: 'feature', feature: 'instructions' }],
  ['proposals', { kind: 'feature', feature: 'history' }],
  ['purged_record_keys', { kind: 'feature', feature: 'history' }],
  [
    'push_subscriptions',
    {
      kind: 'not-supported',
      feature: 'sign-in',
      reason: 'made with the push keys of v1; turn notifications on again in each browser',
    },
  ],
  ['record_attachments', { kind: 'feature', feature: 'history' }],
  ['records', { kind: 'feature', feature: 'history' }],
  [
    'recoveries',
    { kind: 'derived', reason: 'v1 list of its restores, whose records come across as history' },
  ],
  [
    'refusals',
    {
      kind: 'not-supported',
      feature: 'sign-in',
      reason: 'when v1 last turned a caller away; the records of it stay in imported history',
    },
  ],
  ['reminder_moves', { kind: 'feature', feature: 'reminders' }],
  ['reminder_versions', { kind: 'feature', feature: 'reminders' }],
  ['reminders', { kind: 'feature', feature: 'reminders' }],
  [
    'rule_exports',
    { kind: 'lapsed', reason: 'v1 records of its exports to Git; v2 has no such repository' },
  ],
  ['rule_fires', { kind: 'feature', feature: 'rules' }],
  ['rule_revisions', { kind: 'feature', feature: 'rules' }],
  ['rule_versions', { kind: 'feature', feature: 'rules' }],
  ['rules', { kind: 'feature', feature: 'rules' }],
  ['runtime_rules', { kind: 'feature', feature: 'rules' }],
  ['runtime_task_definitions', { kind: 'feature', feature: 'tasks' }],
  [
    'sandboxes',
    {
      kind: 'derived',
      reason:
        "v1's projection of its own sandboxes; the report names each one left on the sandbox host",
    },
  ],
  ['schema_version', { kind: 'feature', feature: 'history' }],
  ['search_calls', { kind: 'feature', feature: 'spending' }],
  ['seeded_rules', { kind: 'feature', feature: 'rules' }],
  ['skill_export_attempts', { kind: 'feature', feature: 'skills' }],
  ['skill_exports', { kind: 'feature', feature: 'skills' }],
  ['skill_versions', { kind: 'feature', feature: 'skills' }],
  ['snapshot_rules', { kind: 'feature', feature: 'rules' }],
  ['snapshot_skills', { kind: 'feature', feature: 'skills' }],
  [
    'spend_ledger',
    {
      kind: 'lapsed',
      reason: 'v1 counts of what was spent; in v2 each period starts from nothing',
    },
  ],
  [
    'spend_provider_holds',
    { kind: 'lapsed', reason: 'v1 caps on model spending, which the provider sets in v2' },
  ],
  [
    'spend_provider_raises',
    { kind: 'lapsed', reason: 'v1 caps on model spending, which the provider sets in v2' },
  ],
  [
    'spend_provider_stops',
    { kind: 'lapsed', reason: 'v1 caps on model spending, which the provider sets in v2' },
  ],
  [
    'spend_raises',
    { kind: 'lapsed', reason: 'v1 caps on model spending, which the provider sets in v2' },
  ],
  [
    'spend_route_holds',
    { kind: 'lapsed', reason: 'v1 caps on model spending, which the provider sets in v2' },
  ],
  [
    'spend_route_raises',
    { kind: 'lapsed', reason: 'v1 caps on model spending, which the provider sets in v2' },
  ],
  [
    'spend_route_stops',
    { kind: 'lapsed', reason: 'v1 caps on model spending, which the provider sets in v2' },
  ],
  [
    'spend_stop',
    { kind: 'lapsed', reason: 'v1 caps on model spending, which the provider sets in v2' },
  ],
  [
    'spend_turns',
    {
      kind: 'lapsed',
      reason: 'v1 counts of what was spent; in v2 each period starts from nothing',
    },
  ],
  [
    'spend_turns_folded',
    {
      kind: 'lapsed',
      reason: 'v1 counts of what was spent; in v2 each period starts from nothing',
    },
  ],
  ['stored_credentials', { kind: 'no-feature-yet', feature: 'stored credentials' }],
  ['suggested_rule_answers', { kind: 'feature', feature: 'rules' }],
  ['suggested_rule_checks', { kind: 'feature', feature: 'rules' }],
  ['suggested_rule_groups', { kind: 'feature', feature: 'rules' }],
  [
    'task_definition_exports',
    { kind: 'lapsed', reason: 'v1 records of its exports to Git; v2 has no such repository' },
  ],
  ['task_definition_versions', { kind: 'feature', feature: 'tasks' }],
  ['task_messages', { kind: 'feature', feature: 'tasks' }],
  ['task_runs', { kind: 'feature', feature: 'tasks' }],
  ['task_waits', { kind: 'feature', feature: 'tasks' }],
  ['tasks', { kind: 'feature', feature: 'tasks' }],
  [
    'threads',
    { kind: 'derived', reason: 'an index of record sequences per thread, rebuilt from history' },
  ],
  ['timers', { kind: 'feature', feature: 'tasks' }],
  ['trigger_definitions', { kind: 'feature', feature: 'reminders' }],
  ['trigger_keys', { kind: 'feature', feature: 'reminders' }],
  ['trigger_sources', { kind: 'feature', feature: 'reminders' }],
  [
    'turn_input_captures',
    { kind: 'lapsed', reason: 'v1 copies of model requests, which v1 deletes within 30 days' },
  ],
  [
    'turn_input_misses',
    { kind: 'lapsed', reason: 'v1 copies of model requests, which v1 deletes within 30 days' },
  ],
  [
    'turn_inputs',
    { kind: 'lapsed', reason: 'v1 copies of model requests, which v1 deletes within 30 days' },
  ],
  ['vault_entries', { kind: 'feature', feature: 'vault' }],
  ['vault_groups', { kind: 'feature', feature: 'vault' }],
  ['vault_key_marks', { kind: 'feature', feature: 'vault' }],
  ['vault_lock', { kind: 'feature', feature: 'vault' }],
  ['vault_lock_copies', { kind: 'feature', feature: 'vault' }],
  ['wake_arrival_cleanup', { kind: 'feature', feature: 'mail' }],
  ['wake_held', { kind: 'feature', feature: 'mail' }],
  ['wake_rule_windows', { kind: 'feature', feature: 'mail' }],
  ['wake_rules', { kind: 'feature', feature: 'mail' }],
  ['wallet_purchases', { kind: 'feature', feature: 'wallet' }],
  [
    'web_fetch_links',
    {
      kind: 'lapsed',
      reason: 'v1 link numbers; the model starts v2 without the results they name',
    },
  ],
  [
    'web_fetch_pages',
    { kind: 'lapsed', reason: 'v1 stored pages; the words the model read stay in the history' },
  ],
  ['widget_instances', { kind: 'feature', feature: 'wall screens' }],
  ['writer_epoch', { kind: 'derived', reason: 'v1 writer fencing; v2 takes its own writer lock' }],
  ['written_skills', { kind: 'feature', feature: 'skills' }],
]);
