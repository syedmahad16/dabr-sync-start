export interface CheckDefinition {
  check_key: string;
  label: string;
  what_it_checks: string;
  pass_criteria: string;
  warn_criteria: string;
  fail_criteria: string;
  fail_message: string;
  fixed_by: string;
  module: string;
  gate: "access_compliance" | "kickoff" | "build" | "testing" | "go_live";
  priority: "V1" | "V1.5";
}

export const CHECKS_CATALOG: CheckDefinition[] = [
  {
    check_key: "same_number",
    label: "AI and fallback differ",
    what_it_checks: "AI number and human fallback are not the same",
    pass_criteria: "Both provided and differ",
    warn_criteria: "One missing",
    fail_criteria: "Identical",
    fail_message:
      "The AI number and the human fallback are the same. Calls will loop. Please provide a different fallback number.",
    fixed_by: "client",
    module: "voice_ai",
    gate: "access_compliance",
    priority: "V1",
  },
  {
    check_key: "privacy_page_live",
    label: "Privacy/Terms live",
    what_it_checks: "Both URLs return HTTP 200 and contain policy-like content",
    pass_criteria: "Both resolve with relevant content",
    warn_criteria: "One resolves or content ambiguous",
    fail_criteria: "Neither resolves",
    fail_message:
      "Your Privacy and Terms pages aren't loading. A2P requires these to be live. We checked: [url]",
    fixed_by: "client",
    module: "a2p",
    gate: "access_compliance",
    priority: "V1",
  },
  {
    check_key: "consent_language_present",
    label: "SMS consent on forms",
    what_it_checks: "Site has opt-in language and unchecked-by-default checkbox",
    pass_criteria: "Found",
    warn_criteria: "Ambiguous - manual review needed",
    fail_criteria: "Not found",
    fail_message:
      "We couldn't find SMS consent language on your site. If your form collects phone numbers you'll need: 'By providing your phone number you agree to receive text messages...'",
    fixed_by: "Mahad advises + client",
    module: "a2p",
    gate: "build",
    priority: "V1",
  },
  {
    check_key: "file_quality",
    label: "Logo/photo quality",
    what_it_checks: "Logo meets min dimensions and usable format; photos meet min size",
    pass_criteria: "Meets all",
    warn_criteria: "Below threshold but usable",
    fail_criteria: "Unusable",
    fail_message:
      "The logo you uploaded is [x]px. We need at least 500px. Can you send a higher-resolution version?",
    fixed_by: "client",
    module: "website",
    gate: "access_compliance",
    priority: "V1",
  },
  {
    check_key: "access_test_manual",
    label: "Access actually works",
    what_it_checks: "Mahad logged into platform with delegated access and confirms it works",
    pass_criteria: "Confirmed by Mahad",
    warn_criteria: "",
    fail_criteria: "Cannot log in or access insufficient",
    fail_message:
      "We couldn't access [platform]. Here's what we tried: [x]. Please [specific fix].",
    fixed_by: "client",
    module: "all",
    gate: "access_compliance",
    priority: "V1",
  },
  {
    check_key: "recipient_test_delivered",
    label: "Test message delivered",
    what_it_checks: "Test message sent to each notification recipient and confirmed",
    pass_criteria: "All received",
    warn_criteria: "Some received",
    fail_criteria: "None received",
    fail_message:
      "We sent a test message to [name]. It didn't go through. Please check the address.",
    fixed_by: "client",
    module: "voice_ai, ghl, website",
    gate: "testing",
    priority: "V1",
  },
  {
    check_key: "url_live",
    label: "URL resolves",
    what_it_checks: "Any client-provided URL returns 200 with expected content",
    pass_criteria: "200 with expected content",
    warn_criteria: "200 but ambiguous",
    fail_criteria: "404 or timeout",
    fail_message: "The link you provided isn't loading. Please check it: [url]",
    fixed_by: "client",
    module: "a2p, ghl, website",
    gate: "access_compliance",
    priority: "V1",
  },
  {
    check_key: "form_completeness",
    label: "GHL form complete",
    what_it_checks: "Every form has Status + Tracking workflows and Meta tracking if active",
    pass_criteria: "All complete",
    warn_criteria: "One missing",
    fail_criteria: "Multiple missing",
    fail_message: "Form [x] is missing [y]. Add before go-live.",
    fixed_by: "Mahad",
    module: "ghl_buildout",
    gate: "testing",
    priority: "V1.5",
  },
  {
    check_key: "pipeline_stage_consistency",
    label: "Pipeline stages consistent",
    what_it_checks: "Every pipeline has stages its workflows depend on",
    pass_criteria: "All consistent",
    warn_criteria: "One mismatch",
    fail_criteria: "Multiple",
    fail_message:
      "Pipeline [x] has no 'Converted' stage but Review Request triggers on it. Add the stage or change the trigger.",
    fixed_by: "Mahad",
    module: "ghl_buildout",
    gate: "testing",
    priority: "V1.5",
  },
  {
    check_key: "workflow_test_passed",
    label: "Workflows fire",
    what_it_checks: "Each workflow fires once with test contact and produces expected action",
    pass_criteria: "All fire",
    warn_criteria: "Minor issues",
    fail_criteria: "Workflow doesn't fire",
    fail_message: "Workflow [x] didn't fire on test contact. Check trigger.",
    fixed_by: "Mahad",
    module: "ghl_buildout",
    gate: "testing",
    priority: "V1.5",
  },
  {
    check_key: "sequence_test_passed",
    label: "Sequences fire",
    what_it_checks: "Each sequence fires through full flow including all branches",
    pass_criteria: "All steps fire",
    warn_criteria: "One branch skipped",
    fail_criteria: "Sequence doesn't fire",
    fail_message: "Sequence [x] skipped step [y]. Check condition.",
    fixed_by: "Mahad",
    module: "ghl_buildout",
    gate: "testing",
    priority: "V1.5",
  },
  {
    check_key: "data_import_consent",
    label: "Imported contacts consented",
    what_it_checks:
      "Every imported contact has documented SMS consent or is excluded from SMS sequences",
    pass_criteria: "All consented or all excluded",
    warn_criteria: "Mix with clear exclusion list",
    fail_criteria: "No consent tracking",
    fail_message:
      "You're importing [x] contacts and sending SMS. Some have no documented consent. Exclude them or add a re-consent flow.",
    fixed_by: "Mahad + client",
    module: "ghl_buildout",
    gate: "access_compliance",
    priority: "V1.5",
  },
  {
    check_key: "field_mapping_complete",
    label: "Import fields mapped",
    what_it_checks: "Every source field mapped to GHL field or consciously dropped",
    pass_criteria: "Mapping documented",
    warn_criteria: "Minor unmapped fields",
    fail_criteria: "No mapping",
    fail_message: "Field [x] from [source] is not mapped to GHL. Map or drop it consciously.",
    fixed_by: "Mahad",
    module: "ghl_buildout",
    gate: "kickoff",
    priority: "V1.5",
  },
];
