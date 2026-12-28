import { expect, test } from 'bun:test';
import { createFakeCodeRuntime, runFakeLines } from '@heynixie/code/test-utils';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { buildListedNixie } from './build-listed-nixie.ts';
import { buildNixieCapabilities } from './build-nixie-capabilities.ts';
import { CONTEXT_OPERATIONS } from './constants.ts';
import { systemIDs } from './system-ids.ts';
import { buildMockActors } from './test-utils/build-mock-actors.ts';
import { buildTestNixie } from './test-utils/start-test-nixie.ts';

function setupTest() {
  const actors = buildMockActors();
  const listed = buildListedNixie();

  return {
    build: (hasCode: boolean, hasScripts = false, hasRenderer = true, hasComputer = false) =>
      buildNixieCapabilities({
        hasCode,
        hasComputer,
        hasScripts,
        hasRenderer,
        features: listed.plan.features,
      }),
    readTaskToolNames: () => listed.built.assistant.listTaskTools().map((tool) => tool.name),
    readTaskToolNamesWith: (rows: Readonly<Record<string, readonly string[]>>) =>
      buildTestNixie(
        actors,
        { homeZone: 'UTC', ids: systemIDs, clock: systemClock, log: () => {} },
        () => ({ features: [], rows }),
      )
        .built.assistant.listTaskTools()
        .map((tool) => tool.name),
    startHost: (withCodeRunner: boolean) => {
      const fake = createFakeCodeRuntime(runFakeLines);

      const options = withCodeRunner
        ? { codeRunner: { runtime: fake.runtime, image: 'code-test' } }
        : {};

      return startAssistantTestHost(
        [
          { text: 'Compared.', when: (request) => request.system.includes('Compare kettles') },
          { text: 'Noted.', when: (request) => !request.system.includes('Compare kettles') },

          // for the turn the task's report wakes, on its own or with the post
          { text: 'Thanks.', when: (request) => !request.system.includes('Compare kettles') },
        ],
        options,
      );
    },
  };
}

test("it offers the conversation's model and a task's model their tools by name, the code ones included, when a code runner is set", async () => {
  const ctx = setupTest();

  const testHost = await ctx.startHost(true);

  await testHost.nixie.you.act('tasks.create', {
    name: 'Compare kettles',
    brief: 'Compare three kettles and report the quietest.',
  });

  await testHost.nixie.you.act('conversation.post', { text: 'Plant the garlic.' });

  const toolNames = await waitFor(() => {
    const named = {
      conversation: testHost.scripted.requests
        .find((request) => !request.system.includes('Compare kettles'))
        ?.tools.map((tool) => tool.name),
      task: testHost.scripted.requests
        .find((request) => request.system.includes('Compare kettles'))
        ?.tools.map((tool) => tool.name),
    };

    expect(named).toStrictEqual({ conversation: expect.any(Array), task: expect.any(Array) });

    return named;
  });

  expect(toolNames).toStrictEqual({
    conversation: [
      'actions_list',
      'agents_create',
      'agents_list',
      'backups_read',
      'backups_stage',
      'calls_brief',
      'calls_list',
      'code_run',
      'coding_list',
      'coding_message',
      'coding_read',
      'coding_stop',
      'conversation_forget',
      'files_look',
      'files_send',
      'google_list_accounts',
      'images_forget',
      'images_import',
      'images_list',
      'images_name',
      'images_pin',
      'images_profiles',
      'images_read',
      'images_unpin',
      'instructions_edit',
      'instructions_list',
      'instructions_read',
      'log_read',
      'mcp_list_servers',
      'memory_edit',
      'memory_list_unused',
      'memory_move_topic',
      'memory_pin',
      'memory_recall',
      'memory_remember',
      'memory_restore',
      'memory_retire',
      'models_list_for_tasks',
      'moments_edit',
      'moments_find',
      'moments_keep',
      'moments_link',
      'moments_read',
      'moments_reflect',
      'moments_restore',
      'moments_retire',
      'moments_unlink',
      'nixie_status',
      'notebook_edit',
      'notebook_edit_checklist',
      'notebook_find',
      'notebook_forget',
      'notebook_link',
      'notebook_list',
      'notebook_list_broken_links',
      'notebook_read',
      'notebook_restore',
      'notebook_retire',
      'notebook_unlink',
      'notebook_versions',
      'notebook_walk',
      'notebook_write',
      'places_block',
      'places_list',
      'places_propose',
      'places_propose_contact',
      'places_remove',
      'proposals_list',
      'proposals_withdraw',
      'reminders_cancel',
      'reminders_edit',
      'reminders_list',
      'reminders_set',
      'reminders_skip',
      'reminders_snooze',
      'results_read',
      'rules_change',
      'rules_list',
      'rules_propose_mandate',
      'screens_add_instance',
      'screens_edit_widget',
      'screens_list',
      'screens_list_layouts',
      'screens_list_widgets',
      'screens_place',
      'screens_preview',
      'screens_preview_widget',
      'screens_publish_widget',
      'screens_read',
      'screens_read_widget',
      'screens_remove_layout',
      'screens_restore',
      'screens_restore_layout',
      'screens_retire',
      'screens_save_layout',
      'screens_send_to_page',
      'screens_set_idle',
      'screens_set_inputs',
      'screens_set_layout',
      'screens_show',
      'screens_write_widget',
      'skills_edit',
      'skills_read',
      'skills_restore',
      'skills_retire',
      'skills_write',
      'tasks_change',
      'tasks_create',
      'tasks_list',
      'tasks_message',
      'tasks_read',
      'tasks_runs',
      'tasks_stop',
      'time_now',
      'triggers_list',
      'triggers_postpone',
      'triggers_set',
      'triggers_skip',
      'triggers_stop',
      'web_fetch',
      'turn_end_silently',
    ],
    task: [
      'actions_list',
      'agents_create',
      'agents_list',
      'calls_list',
      'code_run',
      'coding_list',
      'coding_message',
      'coding_read',
      'coding_stop',
      'files_look',
      'files_send',
      'google_list_accounts',
      'images_forget',
      'images_import',
      'images_list',
      'images_name',
      'images_pin',
      'images_profiles',
      'images_read',
      'images_unpin',
      'log_read',
      'memory_edit',
      'memory_list_unused',
      'memory_move_topic',
      'memory_pin',
      'memory_recall',
      'memory_remember',
      'memory_restore',
      'memory_retire',
      'moments_edit',
      'moments_find',
      'moments_keep',
      'moments_link',
      'moments_read',
      'moments_reflect',
      'moments_restore',
      'moments_retire',
      'moments_unlink',
      'notebook_edit',
      'notebook_edit_checklist',
      'notebook_find',
      'notebook_forget',
      'notebook_link',
      'notebook_list',
      'notebook_list_broken_links',
      'notebook_read',
      'notebook_restore',
      'notebook_retire',
      'notebook_unlink',
      'notebook_versions',
      'notebook_walk',
      'notebook_write',
      'places_block',
      'places_list',
      'places_propose',
      'places_propose_contact',
      'places_remove',
      'proposals_withdraw',
      'reminders_cancel',
      'reminders_edit',
      'reminders_list',
      'reminders_set',
      'reminders_skip',
      'reminders_snooze',
      'results_read',
      'screens_add_instance',
      'screens_edit_widget',
      'screens_list',
      'screens_list_layouts',
      'screens_list_widgets',
      'screens_place',
      'screens_preview',
      'screens_preview_widget',
      'screens_publish_widget',
      'screens_read',
      'screens_read_widget',
      'screens_remove_layout',
      'screens_restore',
      'screens_restore_layout',
      'screens_retire',
      'screens_save_layout',
      'screens_send_to_page',
      'screens_set_idle',
      'screens_set_inputs',
      'screens_set_layout',
      'screens_show',
      'screens_write_widget',
      'tasks_list',
      'tasks_message',
      'time_now',
      'triggers_list',
      'triggers_set',
      'triggers_stop',
      'web_fetch',
      'turn_end_silently',
    ],
  });
});

test("it offers the conversation's model and a task's model their tools by name, without code_run, when no code runner is set", async () => {
  const ctx = setupTest();

  const testHost = await ctx.startHost(false);

  await testHost.nixie.you.act('tasks.create', {
    name: 'Compare kettles',
    brief: 'Compare three kettles and report the quietest.',
  });

  await testHost.nixie.you.act('conversation.post', { text: 'Plant the garlic.' });

  const toolNames = await waitFor(() => {
    const named = {
      conversation: testHost.scripted.requests
        .find((request) => !request.system.includes('Compare kettles'))
        ?.tools.map((tool) => tool.name),
      task: testHost.scripted.requests
        .find((request) => request.system.includes('Compare kettles'))
        ?.tools.map((tool) => tool.name),
    };

    expect(named).toStrictEqual({ conversation: expect.any(Array), task: expect.any(Array) });

    return named;
  });

  expect(toolNames).toStrictEqual({
    conversation: [
      'actions_list',
      'agents_create',
      'agents_list',
      'backups_read',
      'backups_stage',
      'calls_brief',
      'calls_list',
      'coding_list',
      'coding_message',
      'coding_read',
      'coding_stop',
      'conversation_forget',
      'files_look',
      'files_send',
      'google_list_accounts',
      'images_forget',
      'images_import',
      'images_list',
      'images_name',
      'images_pin',
      'images_profiles',
      'images_read',
      'images_unpin',
      'instructions_edit',
      'instructions_list',
      'instructions_read',
      'log_read',
      'mcp_list_servers',
      'memory_edit',
      'memory_list_unused',
      'memory_move_topic',
      'memory_pin',
      'memory_recall',
      'memory_remember',
      'memory_restore',
      'memory_retire',
      'models_list_for_tasks',
      'moments_edit',
      'moments_find',
      'moments_keep',
      'moments_link',
      'moments_read',
      'moments_reflect',
      'moments_restore',
      'moments_retire',
      'moments_unlink',
      'nixie_status',
      'notebook_edit',
      'notebook_edit_checklist',
      'notebook_find',
      'notebook_forget',
      'notebook_link',
      'notebook_list',
      'notebook_list_broken_links',
      'notebook_read',
      'notebook_restore',
      'notebook_retire',
      'notebook_unlink',
      'notebook_versions',
      'notebook_walk',
      'notebook_write',
      'places_block',
      'places_list',
      'places_propose',
      'places_propose_contact',
      'places_remove',
      'proposals_list',
      'proposals_withdraw',
      'reminders_cancel',
      'reminders_edit',
      'reminders_list',
      'reminders_set',
      'reminders_skip',
      'reminders_snooze',
      'results_read',
      'rules_change',
      'rules_list',
      'rules_propose_mandate',
      'screens_add_instance',
      'screens_edit_widget',
      'screens_list',
      'screens_list_layouts',
      'screens_list_widgets',
      'screens_place',
      'screens_preview',
      'screens_preview_widget',
      'screens_publish_widget',
      'screens_read',
      'screens_read_widget',
      'screens_remove_layout',
      'screens_restore',
      'screens_restore_layout',
      'screens_retire',
      'screens_save_layout',
      'screens_send_to_page',
      'screens_set_idle',
      'screens_set_inputs',
      'screens_set_layout',
      'screens_show',
      'screens_write_widget',
      'skills_edit',
      'skills_read',
      'skills_restore',
      'skills_retire',
      'skills_write',
      'tasks_change',
      'tasks_create',
      'tasks_list',
      'tasks_message',
      'tasks_read',
      'tasks_runs',
      'tasks_stop',
      'time_now',
      'triggers_list',
      'triggers_postpone',
      'triggers_set',
      'triggers_skip',
      'triggers_stop',
      'web_fetch',
      'turn_end_silently',
    ],
    task: [
      'actions_list',
      'agents_create',
      'agents_list',
      'calls_list',
      'coding_list',
      'coding_message',
      'coding_read',
      'coding_stop',
      'files_look',
      'files_send',
      'google_list_accounts',
      'images_forget',
      'images_import',
      'images_list',
      'images_name',
      'images_pin',
      'images_profiles',
      'images_read',
      'images_unpin',
      'log_read',
      'memory_edit',
      'memory_list_unused',
      'memory_move_topic',
      'memory_pin',
      'memory_recall',
      'memory_remember',
      'memory_restore',
      'memory_retire',
      'moments_edit',
      'moments_find',
      'moments_keep',
      'moments_link',
      'moments_read',
      'moments_reflect',
      'moments_restore',
      'moments_retire',
      'moments_unlink',
      'notebook_edit',
      'notebook_edit_checklist',
      'notebook_find',
      'notebook_forget',
      'notebook_link',
      'notebook_list',
      'notebook_list_broken_links',
      'notebook_read',
      'notebook_restore',
      'notebook_retire',
      'notebook_unlink',
      'notebook_versions',
      'notebook_walk',
      'notebook_write',
      'places_block',
      'places_list',
      'places_propose',
      'places_propose_contact',
      'places_remove',
      'proposals_withdraw',
      'reminders_cancel',
      'reminders_edit',
      'reminders_list',
      'reminders_set',
      'reminders_skip',
      'reminders_snooze',
      'results_read',
      'screens_add_instance',
      'screens_edit_widget',
      'screens_list',
      'screens_list_layouts',
      'screens_list_widgets',
      'screens_place',
      'screens_preview',
      'screens_preview_widget',
      'screens_publish_widget',
      'screens_read',
      'screens_read_widget',
      'screens_remove_layout',
      'screens_restore',
      'screens_restore_layout',
      'screens_retire',
      'screens_save_layout',
      'screens_send_to_page',
      'screens_set_idle',
      'screens_set_inputs',
      'screens_set_layout',
      'screens_show',
      'screens_write_widget',
      'tasks_list',
      'tasks_message',
      'time_now',
      'triggers_list',
      'triggers_set',
      'triggers_stop',
      'web_fetch',
      'turn_end_silently',
    ],
  });
});

test('it lets a task be granted its tools in the table order, the code and computer ones included, and leaves out those its own thread adds', () => {
  const ctx = setupTest();

  expect(ctx.readTaskToolNames()).toStrictEqual([
    'notebook_read',
    'notebook_list',
    'notebook_find',
    'notebook_versions',
    'notebook_list_broken_links',
    'notebook_forget',
    'notebook_write',
    'notebook_edit',
    'notebook_edit_checklist',
    'notebook_link',
    'notebook_unlink',
    'notebook_retire',
    'notebook_restore',
    'notebook_walk',
    'skills_read',
    'time_now',
    'reminders_set',
    'reminders_list',
    'reminders_edit',
    'reminders_skip',
    'reminders_snooze',
    'reminders_cancel',
    'memory_remember',
    'memory_edit',
    'memory_recall',
    'memory_retire',
    'memory_restore',
    'memory_pin',
    'memory_move_topic',
    'memory_list_unused',
    'moments_keep',
    'moments_edit',
    'moments_reflect',
    'moments_link',
    'moments_unlink',
    'moments_retire',
    'moments_restore',
    'moments_find',
    'moments_read',
    'screens_list',
    'screens_read',
    'screens_show',
    'screens_set_idle',
    'screens_set_layout',
    'screens_place',
    'screens_save_layout',
    'screens_restore_layout',
    'screens_list_layouts',
    'screens_remove_layout',
    'screens_write_widget',
    'screens_edit_widget',
    'screens_publish_widget',
    'screens_add_instance',
    'screens_set_inputs',
    'screens_send_to_page',
    'screens_list_widgets',
    'screens_read_widget',
    'screens_preview',
    'screens_preview_widget',
    'screens_add_package',
    'screens_retire',
    'screens_restore',
    'code_run',
    'files_send',
    'images_draw',
    'images_import',
    'images_name',
    'images_pin',
    'images_unpin',
    'images_list',
    'images_read',
    'images_forget',
    'images_profiles',
    'coding_start',
    'coding_steer',
    'coding_watch',
    'coding_find_sessions',
    'coding_message',
    'coding_stop',
    'coding_read',
    'coding_list',
    'computer_browser_open',
    'computer_browser_navigate',
    'computer_browser_reload',
    'computer_browser_read',
    'computer_browser_screenshot',
    'computer_browser_scroll',
    'computer_browser_click',
    'computer_browser_fill',
    'computer_browser_download',
    'computer_browser_close',
    'computer_screenshot',
    'computer_screen_click',
    'computer_screen_type',
    'computer_screen_scroll',
    'computer_run',
    'computer_read_file',
    'computer_write_file',
    'computer_export_file',
    'vault_list',
    'vault_inspect',
    'vault_sign_in',
    'vault_sign_up',
    'vault_change_password',
    'vault_add_site',
    'wallet_pay',
    'wallet_read',
    'wallet_cancel',
    'execute',
    'tasks_create',
    'tasks_list',
    'tasks_stop',
    'models_list_for_tasks',
    'log_read',
    'triggers_set',
    'triggers_list',
    'triggers_stop',
    'agents_list',
    'agents_create',
    'actions_list',
    'places_list',
    'places_block',
    'places_remove',
    'places_propose',
    'places_propose_contact',
    'texts_send',
    'texts_list',
    'texts_read',
    'texts_forget',
    'google_list_accounts',
    'gmail_search',
    'gmail_read',
    'gmail_read_attachment',
    'gmail_label',
    'gmail_draft',
    'gmail_send',
    'gmail_reply',
    'gmail_send_draft',
    'calendar_list_calendars',
    'calendar_list_events',
    'calendar_read_event',
    'calendar_create_event',
    'calendar_change_event',
    'calendar_cancel_event',
    'calendar_respond',
    'drive_search',
    'drive_read',
    'drive_create',
    'drive_change',
    'drive_trash',
    'recordings_ask',
    'calls_ring',
    'calls_list',
    'web_fetch',
    'web_search',
    'mail_list',
    'mail_read',
    'mail_save_attachment',
    'mail_send',
    'mail_reply',
    'files_look',
  ]);
});

test("it lets a task be granted a test feature's tool that the test's own row gives tasks", () => {
  const ctx = setupTest();

  expect(ctx.readTaskToolNamesWith({ 'garden.read': ['tasks'] }).at(-1)).toBe('garden_read');
});

test('it lists no group of a feature that is off', async () => {
  const ctx = setupTest();

  const testHost = await ctx.startHost(false);

  // The first model loads every tool, and the second gets the rest by group.
  await testHost.nixie.you.act('models.choose', {
    conversation: { provider: 'shed', model: 'orchard-small' },
  });

  await testHost.nixie.you.act('conversation.post', { text: 'Plant the garlic.' });

  const request = await waitFor(() => {
    const [first] = testHost.scripted.requests;

    invariant(first !== undefined, 'the model has no request yet');

    return first;
  });

  const listed = JSON.stringify(request);

  expect({
    notebook: listed.includes('- notebook: '),
    code: listed.includes('- code: '),
    names: ['code_run', 'files_send'].filter((name) => listed.includes(name)),
  }).toStrictEqual({ notebook: true, code: true, names: ['files_send'] });
});

test('it gives the conversation and a task their operations in order, the code ones included', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(true);

  expect({
    conversation: capabilities.forKind('conversation'),
    tasks: capabilities.forKind('tasks'),
  }).toStrictEqual({
    conversation: [
      'notebook.read',
      'notebook.list',
      'notebook.find',
      'notebook.versions',
      'notebook.list-broken-links',
      'notebook.forget',
      'notebook.write',
      'notebook.edit',
      'notebook.edit-checklist',
      'notebook.link',
      'notebook.unlink',
      'notebook.retire',
      'notebook.restore',
      'notebook.walk',
      'skills.read',
      'skills.write',
      'skills.edit',
      'skills.retire',
      'skills.restore',
      'time.now',
      'time.skip',
      'time.postpone',
      'time.at',
      'time.repeats',
      'conversation.quiet',
      'reminders.set',
      'reminders.list',
      'reminders.edit',
      'reminders.skip',
      'reminders.snooze',
      'reminders.cancel',
      'memory.remember',
      'memory.edit',
      'memory.recall',
      'memory.retire',
      'memory.restore',
      'memory.pin',
      'memory.move-topic',
      'memory.list-unused',
      'moments.keep',
      'moments.edit',
      'moments.reflect',
      'moments.link',
      'moments.unlink',
      'moments.retire',
      'moments.restore',
      'moments.find',
      'moments.read',
      'screens.list',
      'screens.read',
      'screens.show',
      'screens.set-idle',
      'screens.set-layout',
      'screens.place',
      'screens.save-layout',
      'screens.restore-layout',
      'screens.list-layouts',
      'screens.remove-layout',
      'screens.write-widget',
      'screens.edit-widget',
      'screens.publish-widget',
      'screens.add-instance',
      'screens.set-inputs',
      'screens.send-to-page',
      'screens.list-widgets',
      'screens.read-widget',
      'screens.preview',
      'screens.preview-widget',
      'screens.add-package',
      'screens.retire',
      'screens.restore',
      'screens.changed',
      'code.run',
      'code.send-file',
      'images.draw',
      'images.import',
      'images.name',
      'images.pin',
      'images.unpin',
      'images.list',
      'images.read',
      'images.forget',
      'images.profiles',
      'coding.start',
      'coding.steer',
      'coding.watch',
      'coding.find-sessions',
      'coding.message',
      'coding.stop',
      'coding.read',
      'coding.list',
      'tasks.create',
      'tasks.change',
      'tasks.list',
      'tasks.read',
      'tasks.runs',
      'tasks.stop',
      'models.list-for-tasks',
      'tasks.message',
      'tasks.questions',
      'threads.read',
      'threads.wait',
      'threads.list-waits',
      'threads.stop-wait',
      'agents.list',
      'agents.create',
      'kernel.withdraw',
      'kernel.activity',
      'kernel.status',
      'backups.stage',
      'backups.read',
      'rules.change',
      'rules.list-standing',
      'rules.propose-mandate',
      'places.list',
      'places.block',
      'places.remove',
      'places.propose',
      'places.propose-contact',
      'texts.send',
      'texts.list',
      'texts.read',
      'texts.forget',
      'texts.arrived',
      'google.list-accounts',
      'google.mail-arrived',
      'google.mail-search',
      'google.mail-read',
      'google.mail-read-attachment',
      'google.mail-label',
      'google.mail-draft',
      'google.mail-send',
      'google.mail-reply',
      'google.mail-send-draft',
      'google.calendar-list',
      'google.calendar-list-events',
      'google.calendar-read-event',
      'google.calendar-create-event',
      'google.calendar-change-event',
      'google.calendar-cancel-event',
      'google.calendar-respond',
      'google.drive-search',
      'google.drive-read',
      'google.drive-create',
      'google.drive-change',
      'google.drive-trash',
      'agent.read-results',
      'recordings.ask',
      'mcp.list-servers',
      'calls.ring',
      'calls.brief',
      'calls.list',
      'web.fetch',
      'web.search',
      'mail.list',
      'mail.read',
      'mail.save-attachment',
      'mail.send',
      'mail.reply',
      'mail.arrived',
      'conversation.forget',
      'instructions.list',
      'instructions.read',
      'instructions.edit',
      'files.look',
      'what mcp brings',
    ],
    tasks: [
      'notebook.read',
      'notebook.list',
      'notebook.find',
      'notebook.versions',
      'notebook.list-broken-links',
      'notebook.forget',
      'notebook.write',
      'notebook.edit',
      'notebook.edit-checklist',
      'notebook.link',
      'notebook.unlink',
      'notebook.retire',
      'notebook.restore',
      'notebook.walk',
      'skills.read',
      'time.now',
      'time.at',
      'time.repeats',
      'conversation.quiet',
      'reminders.set',
      'reminders.list',
      'reminders.edit',
      'reminders.skip',
      'reminders.snooze',
      'reminders.cancel',
      'memory.remember',
      'memory.edit',
      'memory.recall',
      'memory.retire',
      'memory.restore',
      'memory.pin',
      'memory.move-topic',
      'memory.list-unused',
      'moments.keep',
      'moments.edit',
      'moments.reflect',
      'moments.link',
      'moments.unlink',
      'moments.retire',
      'moments.restore',
      'moments.find',
      'moments.read',
      'screens.list',
      'screens.read',
      'screens.show',
      'screens.set-idle',
      'screens.set-layout',
      'screens.place',
      'screens.save-layout',
      'screens.restore-layout',
      'screens.list-layouts',
      'screens.remove-layout',
      'screens.write-widget',
      'screens.edit-widget',
      'screens.publish-widget',
      'screens.add-instance',
      'screens.set-inputs',
      'screens.send-to-page',
      'screens.list-widgets',
      'screens.read-widget',
      'screens.preview',
      'screens.preview-widget',
      'screens.add-package',
      'screens.retire',
      'screens.restore',
      'screens.changed',
      'code.run',
      'code.send-file',
      'images.draw',
      'images.import',
      'images.name',
      'images.pin',
      'images.unpin',
      'images.list',
      'images.read',
      'images.forget',
      'images.profiles',
      'coding.start',
      'coding.steer',
      'coding.watch',
      'coding.find-sessions',
      'coding.message',
      'coding.stop',
      'coding.read',
      'coding.list',
      'tasks.create',
      'tasks.list',
      'tasks.stop',
      'models.list-for-tasks',
      'tasks.send',
      'tasks.end',
      'threads.read',
      'threads.wait',
      'threads.list-waits',
      'threads.stop-wait',
      'agents.list',
      'agents.create',
      'kernel.withdraw',
      'kernel.activity',
      'places.list',
      'places.block',
      'places.remove',
      'places.propose',
      'places.propose-contact',
      'texts.send',
      'texts.list',
      'texts.read',
      'texts.forget',
      'texts.arrived',
      'google.list-accounts',
      'google.mail-arrived',
      'google.mail-search',
      'google.mail-read',
      'google.mail-read-attachment',
      'google.mail-label',
      'google.mail-draft',
      'google.mail-send',
      'google.mail-reply',
      'google.mail-send-draft',
      'google.calendar-list',
      'google.calendar-list-events',
      'google.calendar-read-event',
      'google.calendar-create-event',
      'google.calendar-change-event',
      'google.calendar-cancel-event',
      'google.calendar-respond',
      'google.drive-search',
      'google.drive-read',
      'google.drive-create',
      'google.drive-change',
      'google.drive-trash',
      'agent.read-results',
      'recordings.ask',
      'calls.ring',
      'calls.list',
      'web.fetch',
      'web.search',
      'mail.list',
      'mail.read',
      'mail.save-attachment',
      'mail.send',
      'mail.reply',
      'mail.arrived',
      'files.look',
      'what mcp brings',
    ],
  });
});

test('it gives a call what the conversation starts with, the record of a thread and the calls, what reads a calendar, what starts a task, and the goodbye', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(true);

  expect(capabilities.forKind('calls')).toStrictEqual([
    'notebook.read',
    'notebook.find',
    'notebook.write',
    'notebook.edit',
    'skills.read',
    'time.now',
    'reminders.set',
    'reminders.list',
    'memory.remember',
    'memory.edit',
    'memory.recall',
    'tasks.create',
    'tasks.list',
    'tasks.message',
    'threads.read',
    'google.calendar-list',
    'google.calendar-list-events',
    'google.calendar-read-event',
    'calls.list',
    'calls.goodbye',
    'web.fetch',
    'web.search',
  ]);
});

test('it keeps code runs from the conversation and a task with no code runner, and lets both send you a file', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(false);

  expect({
    conversation: capabilities.forKind('conversation').filter((name) => name.startsWith('code.')),
    tasks: capabilities.forKind('tasks').filter((name) => name.startsWith('code.')),
    you: capabilities.forKind('you').filter((name) => name.startsWith('code.')),
  }).toStrictEqual({
    conversation: ['code.send-file'],
    tasks: ['code.send-file'],
    you: ['code.run', 'code.send-file', 'code.forget', 'code.read-sent'],
  });
});

test('it keeps from you only a change of the notebook, what a task, the host command and sign-in do, starting and steering a coding session, using the computer, starting a script, taking back a question, proposing a place, sending, reading and forgetting a text, reading back what tools returned, a fetch and a search of the web, reading and writing the mail of its own mailbox, the rules that nixie suggests or asks for as a task starts, a push to a browser, a ring, a brief, the list and a goodbye of a call, the triggers a wait names, a question about a recording, the work in your Google accounts and their state as a turn begins, the look at a picture, and the work on the pictures of the library, which only a model needs', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(true);

  const yours = new Set(capabilities.forKind('you'));

  expect(capabilities.rows.filter((name) => !yours.has(name))).toStrictEqual([
    'notebook.write',
    'notebook.edit',
    'notebook.edit-checklist',
    'notebook.link',
    'notebook.unlink',
    'notebook.retire',
    'notebook.restore',
    'notebook.walk',
    'time.at',
    'time.repeats',
    'conversation.quiet',
    'moments.keep',
    'moments.reflect',
    'moments.retire',
    'moments.restore',
    'screens.changed',
    'images.draw',
    'images.import',
    'images.name',
    'images.pin',
    'images.unpin',
    'images.profiles',
    'coding.start',
    'coding.steer',
    'coding.watch',
    'coding.find-sessions',
    'computer.browser-open',
    'computer.browser-navigate',
    'computer.browser-reload',
    'computer.browser-read',
    'computer.browser-screenshot',
    'computer.browser-scroll',
    'computer.browser-click',
    'computer.browser-fill',
    'computer.browser-download',
    'computer.browser-close',
    'computer.screenshot',
    'computer.screen-click',
    'computer.screen-type',
    'computer.screen-scroll',
    'computer.run',
    'computer.read-file',
    'computer.write-file',
    'computer.export-file',
    'computer.hand-over',
    'computer.cancel-hand-over',
    'computer.take-back',
    'wallet.pay',
    'wallet.cancel',
    'scripts.run',
    'models.list-for-tasks',
    'tasks.message',
    'tasks.send',
    'tasks.end',
    'kernel.withdraw',
    'places.propose',
    'places.propose-contact',
    'texts.send',
    'texts.list',
    'texts.read',
    'texts.forget',
    'texts.arrived',
    'rules.suggest',
    'rules.grant',
    'google.mail-arrived',
    'google.mail-search',
    'google.mail-read',
    'google.mail-read-attachment',
    'google.mail-label',
    'google.mail-draft',
    'google.mail-send',
    'google.mail-reply',
    'google.mail-send-draft',
    'google.calendar-list',
    'google.calendar-list-events',
    'google.calendar-read-event',
    'google.calendar-create-event',
    'google.calendar-change-event',
    'google.calendar-cancel-event',
    'google.calendar-respond',
    'google.drive-search',
    'google.drive-read',
    'google.drive-create',
    'google.drive-change',
    'google.drive-trash',
    'google.read-status',
    'agent.read-results',
    'devices.rename',
    'recordings.ask',
    'notifications.push',
    'calls.ring',
    'calls.brief',
    'calls.list',
    'calls.goodbye',
    'web.fetch',
    'web.search',
    'mail.read',
    'mail.save-attachment',
    'mail.send',
    'mail.reply',
    'mail.arrived',
    'files.look',
    'devices.issue-operator-code',
    'devices.sign-out-all',
    'log.export',
    'devices.enrol',
  ]);
});

test('it lets the conversation and a task create and stop a task, and the conversation alone change one', () => {
  const steering = ['tasks.create', 'tasks.stop', 'tasks.change'];
  const ctx = setupTest();
  const capabilities = ctx.build(true);

  expect({
    conversation: steering.filter((name) => capabilities.forKind('conversation').includes(name)),
    tasks: steering.filter((name) => capabilities.forKind('tasks').includes(name)),
  }).toStrictEqual({
    conversation: ['tasks.create', 'tasks.stop', 'tasks.change'],
    tasks: ['tasks.create', 'tasks.stop'],
  });
});

test('it lets you and the host interrupt a turn, and nobody else', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(true);

  const callers = [
    'you',
    'conversation',
    'tasks',
    'calls',
    'host',
    'sign-in',
    'screen',
    'reader',
    'context',
  ] as const;

  expect(
    callers.filter((caller) => capabilities.forKind(caller).includes('agent.interrupt')),
  ).toStrictEqual(['you', 'host']);
});

test('it keeps lifting a block, marking a place known and naming one from the assistant', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(true);

  const assistant = new Set([
    ...capabilities.forKind('conversation'),
    ...capabilities.forKind('tasks'),
  ]);

  expect({
    assistant: ['places.lift-block', 'places.mark', 'places.rename'].filter((name) =>
      assistant.has(name),
    ),
    host: capabilities.forKind('host').filter((name) => name.startsWith('places.')),
  }).toStrictEqual({ assistant: [], host: ['places.list', 'places.remove', 'places.mark'] });
});

test('it keeps forgetting, the notices and their undo from the assistant, and gives each read of the turn context only to it', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(true);

  const assistant = new Set([
    ...capabilities.forKind('conversation'),
    ...capabilities.forKind('tasks'),
  ]);

  expect({
    assistant: ['memory.forget', 'memory.notices', 'memory.undo', 'memory.context'].filter((name) =>
      assistant.has(name),
    ),
    context: capabilities.forKind('context'),
  }).toStrictEqual({
    assistant: [],
    context: ['memory.context', 'google.read-status', 'models.context'],
  });
});

test('it never asks before the reads of the turn context, and gives none of them to a thread', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(true);

  const threads = new Set([
    ...capabilities.forKind('conversation'),
    ...capabilities.forKind('tasks'),
  ]);

  expect({
    context: capabilities.forKind('context'),
    threads: CONTEXT_OPERATIONS.filter((operation) => threads.has(operation)),
  }).toStrictEqual({ context: [...CONTEXT_OPERATIONS], threads: [] });
});

test('it gives the conversation and a task each some rows of the table', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(false);

  expect({
    conversation: capabilities.forKind('conversation').length > 0,
    tasks: capabilities.forKind('tasks').length > 0,
  }).toStrictEqual({ conversation: true, tasks: true });
});

test('it lets the conversation and a task add a package only when a renderer can unpack it', () => {
  const ctx = setupTest();

  const listAdders = (hasRenderer: boolean) =>
    ['conversation', 'tasks', 'you'].filter((kind) =>
      ctx.build(false, false, hasRenderer).forKind(kind).includes('screens.add-package'),
    );

  expect({ on: listAdders(true), off: listAdders(false) }).toStrictEqual({
    on: ['conversation', 'tasks', 'you'],
    off: ['you'],
  });
});

test('it gives the conversation and a task scripts only when scripts have a place to run', () => {
  const ctx = setupTest();

  const listScripts = (hasScripts: boolean) =>
    ['conversation', 'tasks', 'you'].map((kind) =>
      ctx
        .build(false, hasScripts)
        .forKind(kind)
        .filter((name) => name.startsWith('scripts.')),
    );

  const reached = ['scripts.run', 'scripts.result', 'scripts.stop'];
  const yours = ['scripts.result', 'scripts.stop'];

  expect({ on: listScripts(true), off: listScripts(false) }).toStrictEqual({
    on: [reached, reached, yours],
    off: [[], [], yours],
  });
});

test('it gives the computer to the conversation and a task only when there is one, and leaves its page to you', () => {
  const ctx = setupTest();

  const listComputer = (hasComputer: boolean) =>
    ['conversation', 'tasks', 'you'].map((kind) =>
      ctx
        .build(false, false, true, hasComputer)
        .forKind(kind)
        .filter((name) => name.startsWith('computer.')),
    );

  const shared = [
    'computer.browser-open',
    'computer.browser-navigate',
    'computer.browser-reload',
    'computer.browser-read',
    'computer.browser-screenshot',
    'computer.browser-scroll',
    'computer.browser-click',
    'computer.browser-fill',
    'computer.browser-download',
    'computer.browser-close',
    'computer.screenshot',
    'computer.screen-click',
    'computer.screen-type',
    'computer.screen-scroll',
    'computer.run',
    'computer.read-file',
    'computer.write-file',
    'computer.export-file',
  ];

  const alone = ['computer.hand-over', 'computer.cancel-hand-over', 'computer.take-back'];
  const yours = ['computer.watch', 'computer.take-over', 'computer.hand-back', 'computer.read'];

  expect({ on: listComputer(true), off: listComputer(false) }).toStrictEqual({
    on: [[...shared, ...alone], shared, yours],
    off: [[], [], yours],
  });
});
