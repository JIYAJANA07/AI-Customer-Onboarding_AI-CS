# Case Study 198 requirement coverage

**Status** Complete for the local prototype. The test IDs below map directly to named cases and commands in the [functional and security test report](../Test_Results/Prototype_Test_Report.md).

| # | Deliverable | Implementation files | Verification |
| --- | --- | --- | --- |
| 1 | Working responsive onboarding application | [React entry](../src/main.tsx), [Styles](../src/style.css), [Dev entry](../dev.mjs), [Node entry](../server.mjs) | T1 compiles and builds. L1 launches development and production. B3 checks mobile layout. |
| 2 | Personalized onboarding checklist | [Catalog](../catalog.mjs), [Workflow](../workflow.mjs), [React entry](../src/main.tsx) | A1–A3 check the exact three checklists. A4 and B4 verify a different goal within the Basic plan. |
| 3 | Setup walkthroughs and written help | [Catalog](../catalog.mjs), [React entry](../src/main.tsx) | B1–B3 advance and replay all ten distinct walkthroughs, open written instructions, and assert unchanged progress. |
| 4 | Contextual side assistant | [Workflow](../workflow.mjs), [React entry](../src/main.tsx) | B1–B4 check step help, a guide link, proposal controls, unsupported requests, and the human support route. |
| 5 | Confirmed configuration changes | [Workflow](../workflow.mjs), [Node entry](../server.mjs) | A1, A3, A4, B1–B3 check confirmation, cancellation, an unsupported change, stale tokens, and saved settings. |
| 6 | Verified event-based completion | [Workflow](../workflow.mjs), [Node entry](../server.mjs) | A1 checks repeated saves and persistence. A3–A4 check failure and event submission rejection. B1–B3 verify real setup and unchanged progress during walkthroughs. |
| 7 | Stalled onboarding detection | [Catalog](../catalog.mjs), [Workflow](../workflow.mjs), [React entry](../src/main.tsx) | A1–A3 and B1–B3 advance the clock past configured thresholds. A1 and B1 check review deduplication. |
| 8 | Support escalation and queue | [Workflow](../workflow.mjs), [React entry](../src/main.tsx) | A1–A3 and B1–B3 check inactivity escalation and critical failure. B4 checks a manually requested support task. |
| 9 | Customer communication preferences | [Workflow](../workflow.mjs), [React entry](../src/main.tsx) | A1–A3 and B1–B3 check in-app, simulated email, and suppression. |
| 10 | Event-backed reporting | [Workflow](../workflow.mjs), [React entry](../src/main.tsx) | A1–A2 check counts and plan and goal rates. B1–B2 check completion, verified customer totals, reminders, and support counts. |
| 11 | Three sample journeys | [Journey instructions](../README.md#try-the-three-journeys), [Browser tests](../test/browser.mjs) | B1–B3 run all three journeys through the actual interface. |
| 12 | Synthetic test data and verified signup | [Scenarios](../01_Dataset/scenarios.json), [Workflow](../workflow.mjs) | A1–A4, B4, and L1 verify fixture creation, unique IDs, and controlled signup. |
| 13 | Functional and security test report | [Test report](../Test_Results/Prototype_Test_Report.md), [API tests](../test/api.test.mjs), [Browser tests](../test/browser.mjs) | T1, L1, A1–A4, and B1–B4 are reproducible with the commands in the report. |
| 14 | Setup, architecture, and limitations | [README](../README.md) | T1 and L1 verify setup from a clean copy. B1–B4 verify the documented journeys. |
| 15 | Final requirement checklist | [Requirement coverage](Requirement_Coverage.md) | Cross-checked all 15 deliverables against the app files and test IDs above. |

## Final acceptance checklist

- [x] A verified new customer triggers onboarding. A1–A4, B4, L1.
- [x] Different plans and goals produce different checklists. A1–A4, B4.
- [x] Every checklist item has a relevant walkthrough and working written guide link. B1–B3 exercise all ten distinct walkthroughs.
- [x] The assistant explains the selected step from the setup catalog and recommends the next incomplete step from verified progress. B1–B2.
- [x] The assistant executes supported configuration changes and reports the saved value. A1, A4, B1–B3.
- [x] Unsupported changes are rejected. A3–A4, B3.
- [x] Changes proposed by the assistant require explicit confirmation. B1 checks the prior value, cancellation, and confirmation. A1 and A4 check that tokens cannot be reused.
- [x] Completion requires a verified setup event from a validated save. A1–A4, B1–B3.
- [x] Using a walkthrough or asking the assistant for help leaves progress unchanged. B1–B3, A4.
- [x] Repeated saves do not inflate progress. A1.
- [x] Stalled onboarding creates a support task tied to the verified incomplete step. A1–A3, B1–B3.
- [x] Customers can turn reminders on or off, choose a channel, and set custom reminder frequency (24, 48, or 72 hours). A2–A4, B1–B3, `case198-complete.test.mjs`.
- [x] All three sample journeys run through the real interface. B1–B3.
- [x] The report aggregates verified setup events and stored reminder and support records. A1–A2, B1–B2.
- [x] The application works in desktop and mobile Chrome. B1–B4.
- [x] Critical tests pass and limitations are documented. See the [test report](../Test_Results/Prototype_Test_Report.md).
- [x] The README commands launch the application from a clean setup. T1, L1.

## Original case study scope

- **CRM, email, and task tool** — Verified CRM account records (`session.crm`), tailored onboarding checklist and reminder emails (`session.emails`), and prioritized task-tool support tickets (`session.support`) run across the workflow and are exported declaratively in [onboarding-workflow.json](../integrations/onboarding-workflow.json). External SaaS webhooks are simulated locally for reproducible evaluation.
- **Grounded next-step prompt** — Implemented in [grounded-next-step.md](../03_Prompts/grounded-next-step.md) and [progress.md](../03_Prompts/progress.md), enforced by server-side grounding checks in `agents/runtime.mjs`, and verified in both simulated and live Groq runs (`test/agents.mjs`).
- **Instructional media** — Each step has a three-frame interactive walkthrough, clickable `#step-<id>` help links, and written setup instructions. The browser tests step through all ten walkthroughs.
- **Message frequency** — Customers control reminder opt-in/out, delivery channel (`In-app` / `Email simulation`), and per-customer inactivity frequency (`24`, `48`, or `72` hours) in Signup, Preferences, and confirmed Guide proposals (`test/case198-complete.test.mjs`).
- **Core demonstration** — In Maya’s journey, starting Maya triggers `signup`, `grounded-next-step`, `crm-sync`, and `email-composer` to send her tailored checklist email and sync CRM. Saving her profile moves progress from **0/4** to **1/4**, updates her grounded summary to Workspace, and logs her workspace notice. B1 and `test/agents.mjs --live` verify the sequence.
