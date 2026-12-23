# Case Study 198 — Submission checklist

FlowDesk is a runnable local & hosted-AI prototype for a verified new-customer onboarding journey across CRM account sync, tailored email checklists, and a support task queue, powered by 25 specialized AI agent roles (`agents/runtime.mjs`, `agents/actions.mjs`, `03_Prompts/`).

## CRM, email, and task workflow

See [onboarding-workflow.json](../integrations/onboarding-workflow.json) for the full declarative automation specification.

| Stage | Inputs and action | Evidence |
| --- | --- | --- |
| CRM signup & sync | Validate the selected plan and goal against [catalog.mjs](../catalog.mjs). Record one verified `customer_verified` event. Populate plan features, ordered checklist, help links, and CRM lifecycle record (`crm-sync` agent). | Onboarding shows plan features and the checklist; Reports shows **CRM account sync**. |
| Grounded summary & Guide | Pass plan features, selected goal, checklist, verified completion count, and help links to [grounded-next-step.md](../03_Prompts/grounded-next-step.md) and the routed chat specialist (`router` → specialist). | Onboarding shows the **Grounded Onboarding Summary** with jump link; Guide recommends the next verified incomplete step. |
| Product events | Validate each save and record its matching verified product event (`workflow.mjs`). Derive progress solely from verified events. | Opening walkthroughs or chatting never changes completion counts. |
| Tailored checklist & reminders | On verified signup, create a simulated tailored onboarding checklist email with help links (`email-composer` agent). On inactivity review, evaluate the customer's opt-in, channel, and `24`/`48`/`72`-hour frequency (`reminder-review` agent). | Preferences shows **Simulated onboarding emails** and **Onboarding reminders**. |
| Support task tool | After 72 hours without verified progress, or immediately on a critical SSO setup failure, create one deduplicated support task (`support-review` + `task-triage` agents). | Support shows priority, owner team, triage note, reason, and verified evidence. |
| Measurement | Aggregate verified completions by plan and goal, stalled customers, reminders, and support tasks (`cohort-analyst` + `reports` agents). | Reports displays cohort metrics, AI cohort analysis, CRM sync, and demo clock controls. |

## Event accuracy and user control

- [x] A validated signup starts the journey at zero completed steps (`customer_verified` event).
- [x] Approved plan features and selected goal determine the tailored checklist and help links.
- [x] Only verified product events can mark a required step complete; walkthroughs and chat never inflate progress.
- [x] Grounded next-step prompt recommends the exact first incomplete step from verified progress.
- [x] Customers can toggle workspace notifications, toggle onboarding reminders, choose a channel (`In-app` / `Email simulation`), and select reminder frequency (`24` / `48` / `72` hours) via UI or confirmed Guide proposals.
- [x] The workflow suppresses duplicate events, reminders, and support tasks.
- [x] Reports measure checklist completion and onboarding support needs by plan and goal.
- [x] Multi-agent pipeline executes specialized AI agents (`signup`, `grounded-next-step`, `crm-sync`, `email-composer`, `router`, `step-*`, `preferences`, `recovery`, `reminder-review`, `support-review`, `task-triage`, `cohort-analyst`, `reports`) with simulated Groq responses and deterministic offline fallback.
- [x] Three sample journeys cover Basic (Maya), Pro (Jordan), and Enterprise (Avery) in the demo. [Journey walkthroughs](../README.md#try-the-three-journeys)

## Verification in this workspace

- [x] Production build, simulated Groq agent journey, and Case Study 198 HTTP handler and workflow specification tests passed.
- [x] The live Groq smoke check and full API journey passed with fictional onboarding data. See [the Word handover](FlowDesk_Project_Handover.docx) for test scope and remaining provider integrations.
- [ ] Live CRM, email, and task-tool delivery require configured providers. The runnable prototype uses a local CRM record, email simulation, and a local support queue.
