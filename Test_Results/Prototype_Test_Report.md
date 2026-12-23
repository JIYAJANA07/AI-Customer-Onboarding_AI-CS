# FlowDesk functional and security test report

This records the initial prototype acceptance run. See the [release QA report](../08_Final_Report/Release_QA.md) for current regression and security evidence.

Tested on macOS with Node.js 24.14.0 and Google Chrome. Both test suites create temporary stores. Browser journeys start with empty sessions and use the actual React controls and Node API.

## Reproduction

```sh
npm ci
npm run build
npm test
npm run test:browser
npm run test:launch
```

| ID | Exact automated check | Result |
| --- | --- | --- |
| B1 | The Maya sequence in `npm run test:browser` verifies all four Basic walkthroughs, written help, guide response, cancelled and confirmed changes, an in-app reminder, one support task after repeated review, recovery to 4/4, and persistence on reload. | Passed |
| B2 | The Jordan sequence in `npm run test:browser` verifies the invitation, integration, and team-board walkthroughs, guide answer, confirmed change, 3/5 steps, reminder opt-out, simulated email after re-enabling reminders, stalled integration, customer switching, and a combined completion rate of 7/9 (78%). | Passed |
| B3 | The Avery sequence in `npm run test:browser` uses a 390 × 844 touch viewport. It verifies the mobile guide drawer, admin, security review, and SSO walkthroughs, unsupported request, confirmed change, immediate critical failure, inactivity support task, reminder suppression, and retry to 3/5. It checks horizontal overflow. | Passed |
| B4 | The controlled signup sequence in `npm run test:browser` verifies the Basic plan with the Secure rollout goal and requests support through the guide. The suite fails on console errors, page errors, failed requests, and HTTP errors. | Passed |
| A1 | `npm test` case “Maya / Basic stalls once, receives an in-app reminder, and completes all four steps” checks verified signup, single-use cancellation, duplicate events and workflow deduplication, notification effects, and server restart persistence. | Passed |
| A2 | `npm test` case “Jordan / Pro changes preferences, verifies setup, and gets simulated email and support” checks setup prerequisites, invite validation, preference validation effects, and plan and goal progress. | Passed |
| A3 | `npm test` case “Avery / Enterprise rejects unsupported changes and escalates verified failure and inactivity” checks invalid and replayed failure inputs, inability to apply a missing proposal, and a successful retry. | Passed |
| A4 | `npm test` case “Controlled signup validates selections and customer sessions enforce scope and action allowlists” checks cookie flags, unauthenticated mutations, invalid signup fields, cross-session isolation, forbidden setup steps, event injection rejection, cross-origin mutation rejection, and stale proposal rejection. | Passed |
| L1 | `npm run test:launch` starts `npm run dev` and `npm start` in turn, loads the dashboard in Chrome, and verifies a sample signup succeeds in each entry point. | Passed |
| T1 | `npm ci` and `npm run build` in a clean copy verify install, strict TypeScript, and Vite production bundling. | Passed |

[Browser test](../test/browser.mjs) · [HTTP tests](../test/api.test.mjs) · [Launch test](../test/launch.mjs)

## Defects found and fixed

The first browser passes exposed ambiguous test selectors, a walkthrough selector that included the checkmark, and inactive confirmation buttons that persisted under older messages. Selectors are now scoped to the intended control, and confirmation buttons appear only for the current proposal.

The first clean launch check found that the Vite proxy changed the host used in the backend's origin validation, so development-mode signup returned HTTP 403. Vite now mounts the same API handler directly. Both launch paths pass L1.

The final run has no failed tests. The tests cover local prototype behavior. The [README](../README.md) documents limits around real account verification, integrations, email, the guide, and production deployment.
