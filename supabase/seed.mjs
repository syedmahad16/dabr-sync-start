import { createClient } from '@supabase/supabase-js'
import fs from 'node:fs'
import path from 'node:path'

const checks = [
  { check_key: 'same_number', label: 'AI and fallback differ', what_it_checks: 'AI number and human fallback are not the same', pass_criteria: 'Both provided and differ', warn_criteria: 'One missing', fail_criteria: 'Identical', fail_message: 'The AI number and the human fallback are the same. Calls will loop. Please provide a different fallback number.', fixed_by: 'client', module: 'voice_ai', gate: 'access_compliance', priority: 'V1' },
  { check_key: 'privacy_page_live', label: 'Privacy/Terms live', what_it_checks: 'Both URLs return HTTP 200 and contain policy-like content', pass_criteria: 'Both resolve with relevant content', warn_criteria: 'One resolves or content ambiguous', fail_criteria: 'Neither resolves', fail_message: "Your Privacy and Terms pages aren't loading. A2P requires these to be live. We checked: [url]", fixed_by: 'client', module: 'a2p', gate: 'access_compliance', priority: 'V1' },
  { check_key: 'consent_language_present', label: 'SMS consent on forms', what_it_checks: 'Site has opt-in language and unchecked-by-default checkbox', pass_criteria: 'Found', warn_criteria: 'Ambiguous - manual review needed', fail_criteria: 'Not found', fail_message: "We couldn't find SMS consent language on your site. If your form collects phone numbers you'll need: 'By providing your phone number you agree to receive text messages...'", fixed_by: 'Mahad advises + client', module: 'a2p', gate: 'build', priority: 'V1' },
  { check_key: 'file_quality', label: 'Logo/photo quality', what_it_checks: 'Logo meets min dimensions and usable format; photos meet min size', pass_criteria: 'Meets all', warn_criteria: 'Below threshold but usable', fail_criteria: 'Unusable', fail_message: 'The logo you uploaded is [x]px. We need at least 500px. Can you send a higher-resolution version?', fixed_by: 'client', module: 'website', gate: 'access_compliance', priority: 'V1' },
  { check_key: 'access_test_manual', label: 'Access actually works', what_it_checks: 'Mahad logged into platform with delegated access and confirms it works', pass_criteria: 'Confirmed by Mahad', warn_criteria: '', fail_criteria: 'Cannot log in or access insufficient', fail_message: "We couldn't access [platform]. Here's what we tried: [x]. Please [specific fix].", fixed_by: 'client', module: 'all', gate: 'access_compliance', priority: 'V1' },
  { check_key: 'recipient_test_delivered', label: 'Test message delivered', what_it_checks: 'Test message sent to each notification recipient and confirmed', pass_criteria: 'All received', warn_criteria: 'Some received', fail_criteria: 'None received', fail_message: "We sent a test message to [name]. It didn't go through. Please check the address.", fixed_by: 'client', module: 'voice_ai, ghl, website', gate: 'testing', priority: 'V1' },
  { check_key: 'url_live', label: 'URL resolves', what_it_checks: 'Any client-provided URL returns 200 with expected content', pass_criteria: '200 with expected content', warn_criteria: '200 but ambiguous', fail_criteria: '404 or timeout', fail_message: "The link you provided isn't loading. Please check it: [url]", fixed_by: 'client', module: 'a2p, ghl, website', gate: 'access_compliance', priority: 'V1' },
  { check_key: 'form_completeness', label: 'GHL form complete', what_it_checks: 'Every form has Status + Tracking workflows and Meta tracking if active', pass_criteria: 'All complete', warn_criteria: 'One missing', fail_criteria: 'Multiple missing', fail_message: 'Form [x] is missing [y]. Add before go-live.', fixed_by: 'Mahad', module: 'ghl_buildout', gate: 'testing', priority: 'V1.5' },
  { check_key: 'pipeline_stage_consistency', label: 'Pipeline stages consistent', what_it_checks: 'Every pipeline has stages its workflows depend on', pass_criteria: 'All consistent', warn_criteria: 'One mismatch', fail_criteria: 'Multiple', fail_message: "Pipeline [x] has no 'Converted' stage but Review Request triggers on it. Add the stage or change the trigger.", fixed_by: 'Mahad', module: 'ghl_buildout', gate: 'testing', priority: 'V1.5' },
  { check_key: 'workflow_test_passed', label: 'Workflows fire', what_it_checks: 'Each workflow fires once with test contact and produces expected action', pass_criteria: 'All fire', warn_criteria: 'Minor issues', fail_criteria: "Workflow doesn't fire", fail_message: "Workflow [x] didn't fire on test contact. Check trigger.", fixed_by: 'Mahad', module: 'ghl_buildout', gate: 'testing', priority: 'V1.5' },
  { check_key: 'sequence_test_passed', label: 'Sequences fire', what_it_checks: 'Each sequence fires through full flow including all branches', pass_criteria: 'All steps fire', warn_criteria: 'One branch skipped', fail_criteria: "Sequence doesn't fire", fail_message: 'Sequence [x] skipped step [y]. Check condition.', fixed_by: 'Mahad', module: 'ghl_buildout', gate: 'testing', priority: 'V1.5' },
  { check_key: 'data_import_consent', label: 'Imported contacts consented', what_it_checks: 'Every imported contact has documented SMS consent or is excluded from SMS sequences', pass_criteria: 'All consented or all excluded', warn_criteria: 'Mix with clear exclusion list', fail_criteria: 'No consent tracking', fail_message: "You're importing [x] contacts and sending SMS. Some have no documented consent. Exclude them or add a re-consent flow.", fixed_by: 'Mahad + client', module: 'ghl_buildout', gate: 'access_compliance', priority: 'V1.5' },
  { check_key: 'field_mapping_complete', label: 'Import fields mapped', what_it_checks: 'Every source field mapped to GHL field or consciously dropped', pass_criteria: 'Mapping documented', warn_criteria: 'Minor unmapped fields', fail_criteria: 'No mapping', fail_message: 'Field [x] from [source] is not mapped to GHL. Map or drop it consciously.', fixed_by: 'Mahad', module: 'ghl_buildout', gate: 'kickoff', priority: 'V1.5' },
]

const requirementTemplates = [
  { template_key: 'core.contact_confirmed', module: 'core', title: 'Confirm primary contact details', type: 'info', owner: 'client', condition: 'always', checks: [], gate: 'access_compliance', blocks: null, due_days: 2, status: 'extracted' },
  { template_key: 'core.scope_confirm', module: 'core', title: 'Confirm scope summary', type: 'approval', owner: 'client', condition: 'always', checks: [], gate: 'access_compliance', blocks: null, due_days: 3, status: 'new' },
  { template_key: 'core.fees_ack', module: 'core', title: 'Acknowledge usage billing and third-party fees', type: 'approval', owner: 'client', condition: 'always', checks: [], gate: 'access_compliance', blocks: null, due_days: 3, status: 'new' },
  { template_key: 'core.change_policy', module: 'core', title: 'Acknowledge change-request policy', type: 'approval', owner: 'client', condition: 'always', checks: [], gate: 'access_compliance', blocks: null, due_days: 3, status: 'new' },
  { template_key: 'core.build_brief', module: 'core', title: 'Generate build brief from verified facts', type: 'verification', owner: 'Mahad', condition: 'always', checks: [], gate: 'build', blocks: null, due_days: 0, status: 'new' },
  { template_key: 'a2p.registration_data', module: 'a2p', title: 'Business details for text-message (A2P) registration', type: 'info', owner: 'client', condition: 'module=a2p', checks: [], gate: 'access_compliance', blocks: 'sms', due_days: 3, status: 'extracted' },
  { template_key: 'a2p.dba_confirmed', module: 'a2p', title: 'Confirm brand name vs legal name', type: 'decision', owner: 'client', condition: 'module=a2p', checks: ['dba_declared'], gate: 'access_compliance', blocks: 'sms', due_days: 3, status: 'extracted' },
  { template_key: 'a2p.policy_pages_live', module: 'a2p', title: 'Privacy and Terms pages live on client domain', type: 'verification', owner: 'client', condition: 'module=a2p', checks: ['privacy_page_live'], gate: 'access_compliance', blocks: 'sms', due_days: 5, status: 'extracted' },
  { template_key: 'a2p.consent_checkbox', module: 'a2p', title: 'SMS consent checkbox on every form', type: 'verification', owner: 'Mahad', condition: 'module=a2p', checks: ['consent_language_present'], gate: 'build', blocks: 'sms', due_days: 0, status: 'gap' },
  { template_key: 'a2p.carrier_review', module: 'a2p', title: 'Carrier registration review', type: 'external_wait', owner: 'Mahad', condition: 'module=a2p', checks: [], gate: 'testing', blocks: 'sms', due_days: 0, status: 'new' },
  { template_key: 'voice.numbers', module: 'voice_ai', title: 'AI line + fallback line per location', type: 'info', owner: 'client', condition: 'module=voice_ai', checks: ['same_number'], gate: 'access_compliance', blocks: 'voice', due_days: 3, status: 'gap' },
  { template_key: 'voice.telecom_access', module: 'voice_ai', title: 'Delegated access to phone provider', type: 'access', owner: 'client', condition: 'module=voice_ai', checks: ['access_test_manual'], gate: 'access_compliance', blocks: 'voice', due_days: 5, status: 'gap' },
  { template_key: 'voice.ring_order', module: 'voice_ai', title: 'Ring order and routing per location', type: 'info', owner: 'client', condition: 'module=voice_ai', checks: [], gate: 'kickoff', blocks: 'voice', due_days: 0, status: 'new' },
  { template_key: 'voice.notifications', module: 'voice_ai', title: 'Notification recipients + test delivery', type: 'info', owner: 'client', condition: 'module=voice_ai', checks: ['recipient_test_delivered'], gate: 'kickoff', blocks: null, due_days: 5, status: 'extracted' },
  { template_key: 'voice.handoff_rules', module: 'voice_ai', title: 'Approve AI-to-human handoff rules', type: 'approval', owner: 'client', condition: 'module=voice_ai', checks: [], gate: 'testing', blocks: 'voice', due_days: 5, status: 'new' },
  { template_key: 'voice.script_approval', module: 'voice_ai', title: 'Approve AI call script', type: 'approval', owner: 'client', condition: 'module=voice_ai', checks: [], gate: 'testing', blocks: 'voice', due_days: 5, status: 'new' },
  { template_key: 'voice.test_calls', module: 'voice_ai', title: 'Scripted test calls passed', type: 'verification', owner: 'Mahad', condition: 'module=voice_ai', checks: [], gate: 'testing', blocks: 'voice', due_days: 0, status: 'new' },
  { template_key: 'voice.go_live_approval', module: 'voice_ai', title: 'Final go-live approval', type: 'approval', owner: 'Mahad', condition: 'module=voice_ai', checks: [], gate: 'go_live', blocks: 'voice', due_days: 0, status: 'new' },
  { template_key: 'booking.platform_identified', module: 'booking', title: 'Which booking platform(s)', type: 'info', owner: 'client', condition: 'module in voice_ai|booking', checks: [], gate: 'access_compliance', blocks: 'booking', due_days: 2, status: 'extracted' },
  { template_key: 'booking.access', module: 'booking', title: 'Delegated access to booking platform', type: 'access', owner: 'client', condition: 'booking_platform exists', checks: ['access_test_manual'], gate: 'access_compliance', blocks: 'booking', due_days: 5, status: 'gap' },
  { template_key: 'booking.ids', module: 'booking', title: 'Studio / location IDs', type: 'info', owner: 'client', condition: 'booking_platform exists', checks: [], gate: 'kickoff', blocks: 'booking', due_days: 0, status: 'extracted' },
  { template_key: 'booking.method_confirm', module: 'booking', title: 'Book directly or send link', type: 'decision', owner: 'client', condition: 'module=booking', checks: [], gate: 'kickoff', blocks: 'booking', due_days: 3, status: 'extracted' },
  { template_key: 'web.brand_assets', module: 'website', title: 'Logo + colors + fonts + photos', type: 'file', owner: 'client', condition: 'module=website', checks: ['file_quality'], gate: 'access_compliance', blocks: 'website', due_days: 5, status: 'extracted' },
  { template_key: 'web.current_site_access', module: 'website', title: 'Delegated access to current website', type: 'access', owner: 'client', condition: 'has_current=yes', checks: ['access_test_manual'], gate: 'access_compliance', blocks: 'website', due_days: 7, status: 'extracted' },
  { template_key: 'web.copy_approval', module: 'website', title: 'Approve website copy', type: 'approval', owner: 'client', condition: 'module=website', checks: [], gate: 'testing', blocks: 'website', due_days: 4, status: 'new' },
  { template_key: 'web.design_approval', module: 'website', title: 'Approve website design', type: 'approval', owner: 'client', condition: 'module=website', checks: [], gate: 'testing', blocks: 'website', due_days: 4, status: 'new' },
  { template_key: 'web.launch_approval', module: 'website', title: 'Final website launch approval', type: 'approval', owner: 'Mahad', condition: 'module=website', checks: [], gate: 'go_live', blocks: 'website', due_days: 0, status: 'new' },
  { template_key: 'domain.registrar_identified', module: 'domain', title: 'Identify domain registrar', type: 'info', owner: 'client', condition: 'module in website|domain', checks: [], gate: 'access_compliance', blocks: 'website', due_days: 2, status: 'gap' },
  { template_key: 'domain.access', module: 'domain', title: 'Delegated access to registrar / DNS', type: 'access', owner: 'client', condition: 'module in website|domain', checks: ['access_test_manual'], gate: 'access_compliance', blocks: 'website', due_days: 5, status: 'gap' },
  { template_key: 'ghl.subaccount_access', module: 'ghl_buildout', title: 'Delegated access to GHL sub-account', type: 'access', owner: 'client', condition: 'existing_subaccount!=no', checks: ['access_test_manual'], gate: 'access_compliance', blocks: 'ghl', due_days: 3, status: 'new' },
  { template_key: 'ghl.lead_sources', module: 'ghl_buildout', title: 'Identify lead sources and forms', type: 'info', owner: 'client', condition: 'module=ghl_buildout', checks: [], gate: 'access_compliance', blocks: 'ghl', due_days: 3, status: 'new' },
  { template_key: 'ghl.calendars_needed', module: 'ghl_buildout', title: 'Identify calendars required', type: 'info', owner: 'client', condition: 'module=ghl_buildout', checks: [], gate: 'access_compliance', blocks: 'ghl', due_days: 3, status: 'new' },
  { template_key: 'ghl.review_funnel_decision', module: 'ghl_buildout', title: 'Review funnel needed?', type: 'decision', owner: 'client', condition: 'module=ghl_buildout', checks: [], gate: 'access_compliance', blocks: 'ghl', due_days: 3, status: 'new' },
  { template_key: 'ghl.google_review_link', module: 'ghl_buildout', title: 'Provide Google review link', type: 'info', owner: 'client', condition: 'review_funnel=yes', checks: ['url_live'], gate: 'access_compliance', blocks: 'ghl', due_days: 3, status: 'new' },
  { template_key: 'ghl.meta_access', module: 'ghl_buildout', title: 'Delegated access to Meta Business Manager', type: 'access', owner: 'client', condition: 'meta_ads=yes', checks: ['access_test_manual'], gate: 'access_compliance', blocks: 'ghl', due_days: 5, status: 'new' },
  { template_key: 'ghl.booking_access', module: 'ghl_buildout', title: 'Delegated access to booking system', type: 'access', owner: 'client', condition: 'integration_source exists', checks: ['access_test_manual'], gate: 'access_compliance', blocks: 'ghl', due_days: 5, status: 'new' },
  { template_key: 'ghl.integration_spec', module: 'ghl_buildout', title: 'Integration spec (source, fields, sync)', type: 'info', owner: 'client', condition: 'integration_source exists', checks: [], gate: 'kickoff', blocks: 'ghl', due_days: 5, status: 'new' },
  { template_key: 'ghl.field_mapping', module: 'ghl_buildout', title: 'Field mapping (source to GHL)', type: 'info', owner: 'Mahad', condition: 'integration_source exists', checks: ['field_mapping_complete'], gate: 'kickoff', blocks: 'ghl', due_days: 0, status: 'new' },
  { template_key: 'ghl.import_file_consent', module: 'ghl_buildout', title: 'Mark SMS consent (yes/no) on every contact in any file you send us', type: 'info', owner: 'client', condition: 'import_source exists', checks: [], gate: 'access_compliance', blocks: 'ghl', due_days: 3, status: 'new' },
  { template_key: 'ghl.import_consent', module: 'ghl_buildout', title: 'Verify SMS consent for imported contacts', type: 'verification', owner: 'Mahad', condition: 'import_source exists', checks: ['data_import_consent'], gate: 'access_compliance', blocks: 'ghl', due_days: 0, status: 'new' },
  { template_key: 'ghl.suppression_rules', module: 'ghl_buildout', title: 'Define who must not be contacted', type: 'info', owner: 'client', condition: 'integration_source exists', checks: [], gate: 'kickoff', blocks: 'ghl', due_days: 3, status: 'new' },
  { template_key: 'ghl.sequence_specs', module: 'ghl_buildout', title: 'Sequence specs (per sequence)', type: 'info', owner: 'client', condition: 'module=ghl_buildout', checks: [], gate: 'kickoff', blocks: 'ghl', due_days: 5, status: 'new' },
  { template_key: 'ghl.copy_approval', module: 'ghl_buildout', title: 'Approve sequence copy (per sequence)', type: 'approval', owner: 'client', condition: 'module=ghl_buildout', checks: [], gate: 'testing', blocks: 'ghl', due_days: 3, status: 'new' },
  { template_key: 'ghl.custom_dashboard_decision', module: 'ghl_buildout', title: 'Custom dashboard needed?', type: 'decision', owner: 'client', condition: 'module=ghl_buildout', checks: [], gate: 'access_compliance', blocks: 'ghl', due_days: 3, status: 'new' },
  { template_key: 'ghl.form_completeness', module: 'ghl_buildout', title: 'Every form has Status + Tracking + Meta workflows', type: 'verification', owner: 'Mahad', condition: 'module=ghl_buildout', checks: ['form_completeness'], gate: 'testing', blocks: 'ghl', due_days: 0, status: 'new' },
  { template_key: 'ghl.pipeline_stage_consistency', module: 'ghl_buildout', title: 'Every pipeline has stages its workflows depend on', type: 'verification', owner: 'Mahad', condition: 'module=ghl_buildout', checks: ['pipeline_stage_consistency'], gate: 'testing', blocks: 'ghl', due_days: 0, status: 'new' },
  { template_key: 'ghl.workflow_test_passed', module: 'ghl_buildout', title: 'Each workflow fired once with test contact', type: 'verification', owner: 'Mahad', condition: 'module=ghl_buildout', checks: ['workflow_test_passed'], gate: 'testing', blocks: 'ghl', due_days: 0, status: 'new' },
  { template_key: 'ghl.build_approval', module: 'ghl_buildout', title: 'Final build approval', type: 'approval', owner: 'Mahad', condition: 'module=ghl_buildout', checks: [], gate: 'go_live', blocks: 'ghl', due_days: 0, status: 'new' },
  // December 2026 additions (also in supabase/migrations/002_rulebook_gaps.sql)
  { template_key: 'voice.business_hours', module: 'voice_ai', title: 'Business hours and after-hours behaviour', type: 'info', owner: 'client', condition: 'module=voice_ai', checks: [], gate: 'kickoff', blocks: 'voice', due_days: 3, status: 'retired' },
  { template_key: 'voice.knowledge_base', module: 'voice_ai', title: 'What the AI should know (services, prices, FAQs)', type: 'info', owner: 'client', condition: 'module=voice_ai', checks: [], gate: 'kickoff', blocks: 'voice', due_days: 5, status: 'retired' },
  { template_key: 'voice.transfer_rules', module: 'voice_ai', title: 'When to transfer callers, and to whom', type: 'info', owner: 'client', condition: 'module=voice_ai', checks: [], gate: 'kickoff', blocks: 'voice', due_days: 3, status: 'new' },
  { template_key: 'ghl.subaccount_transfer', module: 'ghl_buildout', title: 'Move the GHL sub-account from your previous agency', type: 'access', owner: 'client', condition: 'subaccount_transfer=yes', checks: ['access_test_manual'], gate: 'access_compliance', blocks: 'ghl', due_days: 7, status: 'new' },
  { template_key: 'ghl.email_domain', module: 'ghl_buildout', title: 'Email sending domain and who manages its DNS', type: 'info', owner: 'client', condition: 'module=ghl_buildout', checks: [], gate: 'access_compliance', blocks: 'ghl', due_days: 3, status: 'new' },
  { template_key: 'ghl.pipelines', module: 'ghl_buildout', title: 'Confirm your pipelines and stages', type: 'info', owner: 'client', condition: 'module=ghl_buildout', checks: [], gate: 'kickoff', blocks: 'ghl', due_days: 3, status: 'new' },
  { template_key: 'ghl.team_users', module: 'ghl_buildout', title: 'Team members who need GHL logins', type: 'info', owner: 'client', condition: 'module=ghl_buildout', checks: [], gate: 'kickoff', blocks: 'ghl', due_days: 3, status: 'new' },
  { template_key: 'ghl.forms', module: 'ghl_buildout', title: 'Forms: fields and where each one goes', type: 'info', owner: 'client', condition: 'module=ghl_buildout', checks: [], gate: 'kickoff', blocks: 'ghl', due_days: 3, status: 'new' },
  { template_key: 'payments.connect', module: 'ghl_buildout', title: 'Connect your payment account to GHL', type: 'access', owner: 'client', condition: 'payments_provider exists', checks: ['access_test_manual'], gate: 'access_compliance', blocks: 'payments', due_days: 5, status: 'new' },
  { template_key: 'payments.setup', module: 'ghl_buildout', title: 'Products, deposits and refund policy', type: 'info', owner: 'client', condition: 'payments_provider exists', checks: [], gate: 'kickoff', blocks: 'payments', due_days: 5, status: 'new' },
  { template_key: 'web.pages_redirects', module: 'website', title: 'Pages to keep, redirects and tracking', type: 'info', owner: 'client', condition: 'module=website', checks: [], gate: 'kickoff', blocks: 'website', due_days: 4, status: 'new' },
  // AI text assistant (also in supabase/migrations/005_ai_text_assistant.sql)
  { template_key: 'chat.channels', module: 'ai_chat', title: 'Where the AI text assistant should reply', type: 'info', owner: 'client', condition: 'module=ai_chat', checks: [], gate: 'kickoff', blocks: 'chat', due_days: 3, status: 'new' },
  { template_key: 'chat.knowledge_base', module: 'ai_chat', title: 'What the AI text assistant should know (services, prices, offers, FAQs)', type: 'info', owner: 'client', condition: 'module=ai_chat', checks: [], gate: 'kickoff', blocks: 'chat', due_days: 5, status: 'retired' },
  { template_key: 'chat.hours_and_handoff', module: 'ai_chat', title: 'Opening hours, and when the AI hands a conversation to your team', type: 'info', owner: 'client', condition: 'module=ai_chat', checks: [], gate: 'kickoff', blocks: 'chat', due_days: 3, status: 'retired' },
  { template_key: 'chat.reply_approval', module: 'ai_chat', title: "Approve the AI text assistant's replies", type: 'approval', owner: 'client', condition: 'module=ai_chat', checks: [], gate: 'testing', blocks: 'chat', due_days: 5, status: 'new' },
  { template_key: 'chat.test_conversations', module: 'ai_chat', title: 'Test conversations passed (SMS, web chat, DMs as sold)', type: 'verification', owner: 'Mahad', condition: 'module=ai_chat', checks: [], gate: 'testing', blocks: 'chat', due_days: 0, status: 'new' },
  // Shared business steps (also in supabase/migrations/012_business_steps.sql)
  { template_key: 'biz.services', module: 'core', title: 'Your services', type: 'info', owner: 'client', condition: 'module in voice_ai|ai_chat', checks: [], gate: 'access_compliance', blocks: 'ai', due_days: 3, status: 'new' },
  { template_key: 'biz.locations', module: 'core', title: 'Your locations and opening hours', type: 'info', owner: 'client', condition: 'module in voice_ai|ai_chat', checks: [], gate: 'access_compliance', blocks: 'ai', due_days: 3, status: 'new' },
  { template_key: 'biz.languages', module: 'core', title: 'Languages your AI should speak', type: 'decision', owner: 'client', condition: 'module in voice_ai|ai_chat', checks: [], gate: 'kickoff', blocks: 'ai', due_days: 3, status: 'new' },
  { template_key: 'voice.voice_choice', module: 'voice_ai', title: "Choose your AI's voice", type: 'decision', owner: 'client', condition: 'module=voice_ai', checks: [], gate: 'kickoff', blocks: 'voice', due_days: 3, status: 'new' },
  { template_key: 'voice.after_hours', module: 'voice_ai', title: "What the AI does when you're closed", type: 'decision', owner: 'client', condition: 'module=voice_ai', checks: [], gate: 'kickoff', blocks: 'voice', due_days: 3, status: 'new' },
  { template_key: 'voice.faqs', module: 'voice_ai', title: 'Questions callers ask, and what the AI must never say', type: 'info', owner: 'client', condition: 'module=voice_ai', checks: [], gate: 'kickoff', blocks: 'voice', due_days: 5, status: 'new' },
  { template_key: 'chat.handoff', module: 'ai_chat', title: 'When the AI hands a conversation to your team', type: 'info', owner: 'client', condition: 'module=ai_chat', checks: [], gate: 'kickoff', blocks: 'chat', due_days: 3, status: 'new' },
  { template_key: 'chat.faqs', module: 'ai_chat', title: 'Questions customers text, and what the AI must never say', type: 'info', owner: 'client', condition: 'module=ai_chat', checks: [], gate: 'kickoff', blocks: 'chat', due_days: 5, status: 'new' },
]

// Loaded only when writing to a database, so `--sql` needs no keys.
function connect() {
  const envPath = path.resolve(process.cwd(), '.env')
  const envContent = fs.readFileSync(envPath, 'utf8')
  const env = Object.fromEntries(
    envContent
      .split('\n')
      .filter((l) => l.trim() && !l.startsWith('#'))
      .map((l) => {
        const idx = l.indexOf('=')
        return [l.slice(0, idx).trim(), l.slice(idx + 1).trim()]
      }),
  )
  return createClient(env.VITE_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY)
}

// `node supabase/seed.mjs --sql` prints the same rows as SQL (saved as seed.sql).
function toSql() {
  const literal = (v) => {
    if (v === null || v === undefined) return 'null'
    if (typeof v === 'number') return String(v)
    if (Array.isArray(v)) return v.length ? `array[${v.map(literal).join(', ')}]::text[]` : `'{}'::text[]`
    return `'${String(v).replaceAll("'", "''")}'`
  }
  const upsert = (table, key, rows) => {
    const cols = Object.keys(rows[0])
    const values = rows.map((row) => `  (${cols.map((c) => literal(row[c])).join(', ')})`)
    const updates = cols.filter((c) => c !== key).map((c) => `  ${c} = excluded.${c}`)
    return `insert into public.${table}\n  (${cols.join(', ')})\nvalues\n${values.join(',\n')}\non conflict (${key}) do update set\n${updates.join(',\n')};\n`
  }
  return [
    '-- Generated from seed.mjs. Do not edit by hand. To regenerate:',
    '--   node supabase/seed.mjs --sql > supabase/seed.sql',
    '-- Safe to run more than once: existing rows are updated, never duplicated.',
    '',
    'begin;',
    '',
    upsert('checks', 'check_key', checks),
    upsert('requirement_templates', 'template_key', requirementTemplates),
    'commit;',
  ].join('\n')
}

async function seed() {
  const supabase = connect()
  console.log('Seeding checks...')
  const { error: checksErr } = await supabase.from('checks').upsert(checks, { onConflict: 'check_key' })
  if (checksErr) throw checksErr
  console.log(`Seeded ${checks.length} checks.`)

  console.log('Seeding requirement_templates...')
  const { error: reqErr } = await supabase.from('requirement_templates').upsert(requirementTemplates, { onConflict: 'template_key' })
  if (reqErr) throw reqErr
  console.log(`Seeded ${requirementTemplates.length} requirement templates.`)
}

if (process.argv.includes('--sql')) {
  console.log(toSql())
} else if (process.argv.includes('--json')) {
  // Used by the automatic tests, so they check the real steps.
  console.log(JSON.stringify({ checks, requirementTemplates }))
} else {
  seed().catch((err) => {
    console.error('Seed failed:', err)
    process.exit(1)
  })
}
