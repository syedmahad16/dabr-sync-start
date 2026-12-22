# Run 1 raw notes (before changes)

## TEST - IronPeak Fitness (gym, voice AI + A2P + booking + light GHL)
Admin /admin
- Website module auto-selected though not sold (SoW only mentions a lead form embed for the client's web person). Domain module added with it. Chips give no reason/quote for why a module was picked.
- Booking platform: AI invented "Custom app with unknown backend". Any non-empty text counts as "exists", so booking.access + booking.ids are generated for a platform nobody knows. No "unknown / to be confirmed" state.
- Source quote for 6 of 10 facts was the SoW title line ("SCOPE OF WORK - TEST: IronPeak ...") — meaningless evidence.
- EIN fact value was the literal word "inferred". "Confirm all" confirms junk like this.
- AI number == fallback number (512-555-0142) shown only as a "conflict" between "front desk" and the number. No admin-side warning that it's the same-number loop.
- Second legal entity (RR Strength Holdings LLC for Round Rock) captured nowhere; A2P form only supports one entity.
- "AI found: ..." label on a switch shows the admin's own typed value after editing.
- Rulebook switches panel shifts layout when a value is set (clicks land on the wrong row).
- Planner took ~3 min with no progress/elapsed indicator; the first-read drafts are visible and editable meanwhile but get replaced when the plan arrives.
- Planner output repeated the preset checklist (call summary recipients = voice.notifications; GHL sub-account access = ghl.subaccount_access; lead import/consent = ghl.import_file_consent). All 8 custom questions were put at Kickoff, so they are hidden from the client until the whole access stage clears.
- Generate step doesn't preview the rulebook checklist.

Client /portal
- Contact step not prefilled from known facts.
- Approvals have nothing to approve: "Confirm scope summary", "Acknowledge fees", "Change-request policy" show one line and a checkbox. No scope, no amounts, no policy text. Approval auto-verifies.
- "Confirm brand name vs legal name" repeats two fields already in the A2P form.
- A2P form: no website URL, no sample messages, no volume, single entity only. "They call us" accepted as opt-in.
- Privacy/Terms: wix.com/about/privacy accepted (HTTP 200) though it's not the client's domain. Client with no pages has no "please create them for us" path.
- same_number check works (caught South Lamar). No question about whether AI answers on the existing line (forward/port) or a new GHL number.
- Access steps: no invite email/username for DABR, no per-provider steps, no "I can't do this" option. Booking access asked at the same time as "which booking platform" (can't grant access to an unknown system).
- "Delegated access to GHL sub-account" asked although the SoW says DABR creates the sub-account.
- "Review funnel needed?" and "Custom dashboard needed?" asked though admin already set review funnel = No. Invites scope creep (client picked Yes).
- "Delegated access to booking platform" and "Delegated access to booking system" both asked (booking.access + ghl.booking_access).
- Kickoff items (8 custom questions incl. legal entities, booking API) locked until access clears.

Admin /board
- BUG: stale check shown. After client fixed numbers, board still shows the old FAIL (Map kept the oldest row per check).
- BUG: the client's note on access items is hidden ("Round Rock: no Comcast login", "We don't have GoHighLevel?").
- Board shows other real projects mixed in; fine, filter works.
- Verify/send back/waive worked; gates recomputed.

## Missing for the GHL build (IronPeak)
- Pipeline stages confirmation, intro-session details per location (coach availability, duration, capacity), FAQ/pricing knowledge base, transfer targets per reason, after-hours behaviour, business hours, timezone.
