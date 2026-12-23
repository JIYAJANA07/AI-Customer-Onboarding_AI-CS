# Case Study 198 release QA

## Release decision

**READY FOR SUBMISSION** as the agreed local prototype. There are no known critical or high-severity defects in the tested scope. Live services, recorded media playback, and model-backed chat are outside that scope. The coverage table marks those gaps explicitly.

## Environment and method

macOS, Node.js 24.14.0, npm 11.9.0, Chrome 158.0.8127.108. The release run used a fresh copy, a lockfile install, and temporary stores. It tested the real React frontend, Node API, and JSON persistence. Tests used fictional customers and issued no requests to external CRM, email, task, or model providers. The npm dependency audit contacted the package registry.

The audit inspected the Vite and Node entry points, React pages, catalog, fixture data, API, session handling, persistence, workflow logic, and all existing tests. It ran the baseline suite, added failure and regression cases, verified fixes, and reran the full suite from clean state. There is no configured linter or separate component runner. Strict TypeScript and browser interactions cover the frontend in this project.

### Final counts

| Area | Executed | Passed | Failed |
| --- | ---: | ---: | ---: |
| API, backend, persistence, and workflow cases | 12 | 12 | 0 |
| Expanded browser checks, including five independent viewport cases | 14 | 14 | 0 |
| Browser end-to-end flows | 4 | 4 | 0 |
| Development and production launch checks | 2 | 2 | 0 |
| Local performance baseline | 1 | 1 | 0 |
| **Automated tests** | **33** | **33** | **0** |
| Strict TypeScript and production build | 1 | 1 | 0 |
| Full dependency audit | 1 | 1 | 0 |

Eight requested verification areas are **NOT TESTED**. See Remaining scope. The recorded E2E browser console contains one expected HTTP 422 for Avery’s attempted SSO setup before workspace creation. The suite asserts that exact negative path and checks for unexpected browser errors and failed requests.

[Clean release output](../06_Test_Results/Release_QA_Output.txt)

## Test evidence

| Case and method | Expected | Observed |
| --- | --- | --- |
| A1–A4, existing HTTP harness | Relevant verified onboarding for three fixtures, safe confirmation, no duplicate completion, correct escalation and reminder delivery channel, and isolated customers | **PASS.** All four existing cases completed. Maya’s 4/4 survived restart. Jordan’s simulated email and Avery’s opt-out matched their preference settings. |
| QA-A01, HTTP against real server | Static assets load, unsupported routes and methods fail cleanly, invalid JSON and types are rejected, and both fixed and streamed oversize bodies receive 413 | **PASS.** 200/204 for served resources, 404 for unknown route, 405 plus Allow, 400/403/409/415/413 for the relevant error cases. Rejected writes left only the signup event. |
| QA-A02, HTTP matrix | Nine plan/goal combinations produce the exact ordered checklist with zero initial progress | **PASS.** All nine permutations matched. Each new customer had a verified account event; the aggregate counted nine. |
| QA-A03, concurrent HTTP requests and stored JSON | Replays create one account, one completion event, and one clock advance; out-of-order completion preserves the next step and survives restart | **PASS.** One account, one task event, one 72-hour offset, one reminder, and one support task. The completed task represented 25% while profile remained next. |
| QA-A04, HTTP with controlled Date, **MOCKED clock** | Changes occur just at the 24h and 72h thresholds, and activity recovery clears stalled status | **PASS.** Before/at/after comparisons used a one-millisecond margin over a daylight-saving transition. Support evidence carried the correct customer ID, step, timestamp, and status. |
| QA-A05, real disk write obstruction | Failed save, confirm, preference change, manual support, and workflow review return 500 without partial state | **PASS.** The store stayed byte-for-byte unchanged after each failure. Retrying after recovery produced the correct event, workspace notice, support task, and reminder, all of which survived restart. |
| QA-A06, HTTP and restart | Both settings support enable and disable; cancelling, replaying or racing tokens cannot make an extra change | **PASS.** All four directions persisted after restart. Each confirmation race produced one success and one 409. Cancellation preserved the saved value. |
| QA-A07, HTTP with controlled Date, **MOCKED clock** | Bad sessions and cross-origin writes fail, another session’s data stays private, and arbitrary event input cannot affect progress | **PASS.** Expired cookie rejected exactly at 30 days; an enrolled customer was visible one millisecond beforehand. Unsupported action, cross-session switch, invalid input, and cross-origin write were rejected. Guide clarified ambiguous input and grounded progress claims. |
| QA-A08, direct calculation using synthetic malformed history | Missing, invalid, future, mismatched, and unverified timestamps or events are excluded from verified progress and activity | **PASS.** Malformed history counted 0%; one valid completion with a duplicated record counted 25%. |
| QA-B01 × 5, live Chrome | The app, walkthrough, form, navigation, and guide are usable with no horizontal overflow or unexpected network/console error at the specified sizes | **PASS.** 1440×900, 1280×720, 768×1024, 390×844, and 320×640. Essential controls worked in all five. Following the guide link closed the mobile drawer. |
| QA-B02, Chrome keyboard and DOM contrast | Visible focus, labeled controls, correct tab order, Escape dismissal and minimum 4.5:1 sampled contrast | **PASS.** Focus returned to the guide button. Sampled ratios were 8.87:1 and 6.36:1. |
| QA-B03, **MOCKED transport** in Chrome then real retry | Loading state and useful malformed-response and offline feedback appear; retry recovers | **PASS.** Invalid response and aborted network request produced alerts. Retrying against the real API reached verified signup. |
| QA-B04, real commit with **MOCKED delivery interruption** | Lost response followed by retry produces one verified account | **PASS.** The server committed the first write, the browser did not receive its response, and retry/reload both showed one account and one verification event. |
| QA-B05, real guide with **MOCKED delay/transport interruption** | Pending state, safe text rendering, empty and ambiguous input handling, and recovery preserve authoritative progress | **PASS.** The delayed guide disabled send, clarified the request, escaped supplied markup as text, and eventually reported 0/4. |
| QA-B06, real browser and disk write obstruction | Failed configuration change emits a clear error and leaves the setting off; retry commits it | **PASS.** No success showed during failure. Retrying the same proposal enabled notifications, which stayed on after reload. |
| QA-B07, real browser cookie removal | A stale page cannot mutate a missing session; reload starts a fresh session | **PASS.** 403 surfaced with recovery text; reload and fresh signup worked. Server-side expiry itself is verified by QA-A07. |
| QA-B08, real browser and HTTP | All four setting directions show confirmed results consistent with Preferences after reload | **PASS.** Workspace notifications and onboarding reminders each switched on and off as requested. |
| QA-B09, real backend stop and restart | Saving during an outage fails without altering completion; restart retains data and retry works | **PASS.** The alert appeared, 1/4 stayed intact, and the retried display name survived reload. |
| QA-B10, **MOCKED hung transport** in Chrome | An outstanding startup call times out and offers a working retry | **PASS.** The ten-second deadline displayed the timeout error and the next request loaded the dashboard. |
| E2E B1–B4, live Chrome | Three complete customer scenarios and a custom signup exercise the actual app | **PASS.** Maya recovered and reached 4/4. Jordan reached 3/5 and generated simulated email and support. Avery reached 3/5 after the expected 422 and retries, with reminders withheld. Custom signup and manual support also passed. |
| L1 × 2, clean development and production launches | Both commands serve usable signup and deny access to the session file | **PASS.** Browser signup and private-file denial passed in both modes. |
| P1, real-browser and HTTP baseline | 96 customers and 480 successful submissions run within local budgets with accurate reporting | **PASS.** The report returned 384/384 verified setup steps. See the performance measurements below. |
| T1 and S1, compiler/build and registry dependency audit | Strict build succeeds and installed dependency tree reports zero advisories | **PASS.** Build succeeded using Vite 8.4.2. npm returned zero known vulnerabilities at test time. |

Sources: [API QA](../test/qa-api.test.mjs), [browser QA](../test/qa-browser.test.mjs), [end-to-end](../test/browser.mjs), [launch](../test/launch.mjs), [performance](../test/performance.mjs).

## Complete requirement coverage

The requirement wording comes from the supplied Case Study 198 checklist and implementation prompt. Status applies to the demonstrated local scope. See test evidence above for expected and observed results.

| Requirement | Implementation | Frontend evidence | Backend evidence | Test result | Status | Remaining issues |
| --- | --- | --- | --- | --- | --- | --- |
| Trigger on a verified new-customer event | Controlled demo signup and sample enrollment | Signup and customer dashboard, E2E B1–B4 | POST signup/fixture, verified event, idempotency, QA-A02/A03 | Initial progress 0; replay creates one verification | Pass | Real CRM enrollment absent |
| Use plan features and selected goals from approved account data | Validated selections and maintained catalog | Plan pill, goal welcome text, ordered tasks, E2E B1–B4 | Catalog and workflow, QA-A02 | All nine combinations matched | Pass | Three demo plans and three goals |
| Generate a concise onboarding summary and next-step recommendations | Verified dashboard counts and guide progress command | Dashboard and guide, E2E B1, QA-B05 | Progress evaluator and chat, A1, QA-A08 | 0/4 and 1/4 match storage and next step | Pass | Rule-based replies |
| Use product events to track completion and avoid guessing progress | Successful saves issue server-authoritative events | Progress bar, verified badge, activity report, QA-B01 | Verified events, duplicate guard, atomic commit, QA-A03/A05/A08 | Duplicate, invalid, or failed actions leave counts accurate | Pass | External event import absent |
| Tailor onboarding to the customer | Plan and goal checklist plus written help | Demonstrations and guide links, E2E B1–B4 | Plans, goals, and instructions in catalog, QA-A02 | Different goals and plans verified | Pass | Local catalog only |
| Detect stalled setup | Elapsed-hour threshold and manual review | Reports clock and stalled badge, E2E B1–B3 | Threshold comparison and review rules, QA-A04 | Exact 24h and 72h boundaries passed | Pass | Review runs when requested |
| Create support tasks with appropriate context | Stall, critical setup failure, and manual request | Support queue, E2E B1–B4 | Approved evidence fields and deduplication, QA-A04/A05 | Correct reason, step, ID, and timestamp; write rollback passed | Pass | Local queue |
| Let customers control message frequency | Reminder opt-in/out, channel, and 24/48/72h cadence | Preferences & Guide proposals, E2E B2/B3, QA-B08 | Validated choices, per-customer `reminderHours`, A2/A3, QA-A06, `case198-complete.test.mjs` | Disabled reminders suppressed; custom 48h/72h cadence enforced and confirmed via Guide | Pass | Local simulated delivery |
| Measure checklist completion and support needs | Report by plan, goal, progress, CRM sync, and AI cohort insight | Reports, E2E B1/B2, P1 | Verified aggregate calculation, A1/A2, QA-A08, `cohort-analyst` | Rates, counts, CRM sync, and 384/384 baseline accurate | Pass | Report scoped to the demo session |
| Onboarding workflow across CRM, email, and task tool | Account CRM sync, tailored checklist & reminder emails, task-tool queue, declarative blueprint | Onboarding, Preferences, Support, Reports, E2E B2/B3 | `session.crm`, `session.emails`, `session.support`, `integrations/onboarding-workflow.json`, QA-A05 | Local cross-app workflow and multi-agent pipeline passed | Pass | External SaaS webhooks simulated locally |
| Grounded next-step prompt | Grounded next-step summary + rule-based fallback using verified state and catalog | Grounded summary card & Guide, E2E B1, QA-B05 | `03_Prompts/grounded-next-step.md`, `agents/runtime.mjs`, QA-A07, `test/agents.mjs --live` | Recommendations use verified counts and exact next step; live Groq run passed | Pass | — |
| Sample customer journeys for different plans | Three fictional fixtures | E2E B1–B3 | Signup, config, progress, queue and reports | Maya 4/4, Jordan 3/5, Avery 3/5 | Pass | Fictional scenarios |
| Event accuracy and user-control checklist | Verified history, duplicate guard, preferences, tokens | E2E B1–B3 and QA-B08 | QA-A03, QA-A05–A08 | Duplicate, failure, scope, and consent checks passed | Pass | Local events and demo settings |
| Many sample guiding videos | Ten in-app walkthroughs with written setup guides | E2E B1–B3, QA-B01 | Catalog instructions and next action | All ten demonstrations opened; forward/back/replay and guide links verified | Pass | Recorded video playback and media fallback not tested |
| Contextual side assistant | Step-aware guide and support link | E2E B1–B4, QA-B05 | Deterministic command and intent rules | Context, error guidance, safe text and clarification work for documented intents | Pass | Narrow intent set |
| Bot can make changes based on customer instructions | Two toggles, four supported directions | E2E B1 and B3, QA-B06/B08 | Customer-bound single-use tokens, QA-A05/A06/A07 | Approval, cancellation, races, rejected commands and failed-save recovery verified | Pass | No arbitrary configuration changes |
| Keep the technology lightweight and avoid unnecessary complexity | React/Vite, Node HTTP and local JSON | L1, T1, P1 | One process, in-process workflow and atomic replacement | Both entry points and local performance passed | Pass | Single writer process |
| Complete frontend testing | Real render, UI navigation, failure recovery and basic accessibility testing | E2E B1–B4 and QA-B01–B10 | Live API except named fault injections | 14 expanded Chrome tests and four E2E cases passed | Partial | Cross-engine and manual screen-reader testing not performed |
| Complete backend testing | HTTP, persistence, time boundaries and workflow regression | Behavior visible through E2E and QA-B06/B09 | 12 API/unit cases plus both launch paths | 12/12 passed | Pass | No multi-process or power-loss durability test |
| Complete end-to-end workflow testing | Real fixtures and custom signup through the app | E2E B1–B4 | Real Node API and isolated stores | 4/4 passed | Pass | External services out of scope |
| Security testing | Session scope and expiry, write validation, private files, escaped text, audit | QA-B05/B07, L1 | QA-A01/A06/A07, L1, S1 | Expected denials passed; zero dependency findings | Pass | Basic local audit; production identity and transport outside scope |
| Responsive design | Five viewport sizes and mobile guide dismissal | QA-B01 × 5, QA-B02 | Same API used at each size | All viewport runs passed with no horizontal overflow | Pass | Mobile Chrome emulation |
| Final release verification | Clean lockfile install, build, tests, and security scan | T1, L1, E2E, QA-B01–B10 | A1–A4, QA-A01–A08, P1, S1 | Clean release run passed | Pass | Release decision applies to local prototype |

## Defect record

| ID and severity | Reproduce and expected behavior | Actual behavior and cause | Files, fix, and regression |
| --- | --- | --- | --- |
| D01 · High · Dependency | Run npm audit on the original lockfile. Expect no known high advisories. | Audit reported one high finding for the Vite dependency tree, including a Windows-specific launch-editor advisory. | Updated Vite 8.0.16 to 8.4.2 in `package.json` and the lockfile. S1 reports zero. T1 and L1 verified compatibility. |
| D02 · High · Session-store exposure | Open the synthetic session file as a development asset in an isolated Vite project. Expect denial. | Vite’s default workspace serving returned HTTP 200 and the synthetic JSON. The original app did not deny its store path. | Added explicit Vite deny rules in `dev.mjs`. L1 verifies 403/404 on a newly generated test store in both entry points. |
| D03 · High · Duplicate workflow side effects | Repeat a committed signup or clock advance after losing its response. Expect one account or one advance. | Each request created another verification record or incremented the clock again because there was no request replay check. | Added session-scoped request IDs and atomic receipts in `workflow.mjs` and retry reuse in `src/main.tsx`. QA-A03 proved concurrent and restart replay safety. QA-B04 tested actual commit with lost delivery. |
| D04 · High · Cookie lifetime | Hold a session past the browser cookie lifetime and use it in a write. Expect rejection. | The server accepted any persisted cookie key regardless of age. | Expiration enforced in `server.mjs`; existing stores are migrated on load. QA-A07 verifies expiry exactly at 30 days after restart. QA-B07 checks stale-browser recovery. |
| D05 · Medium · Failed API status and malformed inputs | Save SSO before a workspace, submit an unsupported method, or send oversized JSON. Expect specific failure statuses and no false completion. | Failed prerequisites returned 200. Unsupported methods returned 404. Streamed oversize handling was vulnerable to losing the intended 413 when the iterator closed the request. | Added 422 with the newly persisted support snapshot, 405 with Allow, bounded body reads, and input allowlists in `server.mjs` and `workflow.mjs`. QA-A01, A2/A3, and the Avery browser flow cover the contract. |
| D06 · Medium · Incorrect handling of malformed history | Calculate progress and report activity with invalid timestamp or mismatched event. Expect verified timeline to omit the record. | History lookup trusted the verified flag for timestamp and activity calculations. Reporting exposed malformed events. | Added event pairing and timestamp validation in `workflow.mjs`. QA-A08 and the end-to-end report assertions verify accurate progress. |
| D07 · Medium · API failure and guide feedback | Break, hang, or delay an API call. Expect usable feedback and retry without fabricated success. | Startup assumed a usable JSON shape, had no request deadline or inline retry, and showed no wait state for a slow guide. | Added response validation, bounded request time, a startup retry action and guide pending state in `src/main.tsx`. QA-B03–B06 and QA-B09–B10 verify failure and recovery. |
| D08 · Medium · Assistant ambiguity | Ask “Disable it” or assume all steps were completed. Expect clarification or verified progress. | Broad matching could return generic setup guidance for unrelated or ambiguous input. | Added clarification and tightened grounded intent routing in `workflow.mjs`. QA-A07 and QA-B05 verify replies and unchanged progress. |
| D09 · Medium · Mobile guide obstruction | Follow a guide link with the mobile drawer open. Expect the selected setup form or support page to be reachable. | The drawer stayed open over the destination, with no Escape dismissal. | Mobile guide links close the drawer and Escape restores focus after the drawer update in `src/main.tsx`. Mobile scroll padding is in `src/style.css`. QA-B01, QA-B02 and E2E B4 verify the change. |

The first clean run caught an intermittent keyboard focus failure. Focus restoration now runs after the drawer update, and the keyboard test waits for the intended focus destination. Two intermediate QA assertions were also corrected without changing the product expectation. The HTTP schema case now creates its anonymous session before asserting authenticated invalid-body responses. The restart browser case explicitly reopens Profile after reload because the dashboard correctly selects Workspace as the next step.

## Performance

P1 uses 96 fictional customers and 480 real API mutations in one session, including 384 setup completions. Times include local browser automation for UI actions and JSON parsing for the API statistic. Budgets were 3,000 ms for first load and populated checklist, 1,500 ms for the guide, 1,000 ms for walkthrough frame and report, and 500 ms for API p95. These are local regression budgets, not production service targets. The final run measured 65 ms for initial readiness, 26 ms for checklist readiness, 110 ms for the guide, 34 ms for a walkthrough frame, 41 ms for the report, and 1 ms API p95. The store was 152,285 bytes and the JavaScript bundle was 209.36 kB uncompressed (65.27 kB gzip). [Clean release output](../06_Test_Results/Release_QA_Output.txt)

## Remaining scope

Eight verification areas were **NOT TESTED** because they fall outside the local prototype or the executed browser environment:

1. Live CRM enrollment and synchronization.
2. Actual email delivery and provider failures.
3. Live task-tool creation and provider failures.
4. Live generative-model integration and its failure cases.
5. Real video playback, pause, resume, and unavailable-video fallback. The app uses synchronous walkthroughs.
6. Non-Chrome browsers and physical mobile devices.
7. Manual screen-reader testing and a full accessibility conformance audit.
8. Multi-process writes and power-loss durability. The app uses one server process and a local JSON store.

No real external integrations were exercised. Mocked tests are labeled in the evidence table. Other known limits include demo-only customer identity and setup actions, session-local analytics, fixed inactivity thresholds, and an on-demand review clock. No production deployment was attempted.

## Reproduce

Use Node.js 22.12+ on the 22.x line or Node.js 24+. Install Google Chrome or set `FLOWDESK_CHROME` to its executable. No credentials or environment file are needed. `FLOWDESK_DATA_DIR` can point to a fresh local folder and `PORT` controls the production listener.

```sh
npm ci
npm run dev
```

In a separate terminal, run the checks. They use separate temporary stores.

```sh
npm run build
npm test
npm run test:browser
npm run test:launch
npm run test:qa
npm run test:performance
npm audit --audit-level=low
```

Run `npm start` to serve the production build. Stop a previous app instance before reusing its data directory. See the [README](../README.md) for the three demo journeys.
