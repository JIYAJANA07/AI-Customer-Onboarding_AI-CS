# Case Study 198 — AI-Powered Customer Onboarding Journey

Case Study 198 is a local onboarding prototype with a Vite, React, and TypeScript frontend and a dependency-free Node.js backend. It includes three fictional customer journeys, interactive setup walkthroughs, a contextual guide, and automatic support rules that you can run with a demo clock.

## Run locally

Use Node.js 22.12+ or 24 and npm from the project folder.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite, usually http://127.0.0.1:5173. For the built version:

```sh
npm run build
npm start
```

Open http://127.0.0.1:3000. Set `PORT` to choose a different production port. The local prototype needs no credentials or environment file. The server listens on loopback. State lives in `.flowdesk/sessions.json`. To start fresh without removing existing data, use a new browser profile or set `FLOWDESK_DATA_DIR` to a new directory.

## Deploy the hosted agent demo on Render

FlowDesk uses Groq's hosted GPT-OSS 20B model (`openai/gpt-oss-20b`) by default for its 25 specialist agent roles. The Render web service loads the API key from its server environment. Groq offers a free tier with usage limits.

1. Create an API key in [Groq Console](https://console.groq.com/keys).
2. Push the project to the Git repository you connect to Render. In Render, create or sync a Blueprint using the repository's [render.yaml](render.yaml).
3. Add `GROQ_API_KEY` in **Environment** on the **flowdesk-onboarding** Node web service. Render asks for it when creating the Blueprint. For an existing service, enter it in the dashboard and redeploy.
4. Open **flowdesk-onboarding**. **flowdesk-onboarding-report** is a separate static report. The app displays **Agent model · openai/gpt-oss-20b** when configured (or your `GROQ_MODEL` override).
5. Start Maya, ask **Explain this step**, save her profile, and advance the demo clock in **Reports**. The AI agent crew pipeline shows all specialists that handled those steps.

On Render's free web service, demo session files are ephemeral and may be lost after a restart or redeploy. Use the demo's fictional customer data because chat questions and relevant demo facts are sent to Groq.

To run the same hosted model from the project checkout, set `GROQ_API_KEY` in the shell environment or put it in the project’s ignored `.env` file, then run `npm run dev`. Set `GROQ_MODEL` to override the default with a Groq model that supports JSON mode. Both `npm run dev` and `npm start` load that file when present. Without a key, local development opens the offline demo. The Render blueprint enables required Groq mode. To use the same mode locally, run `GROQ_REQUIRED=true npm run dev`. If a required Groq request fails on an AI-dependent action, the app reports the API error. Inactivity review uses the server's verified rules even when the model's advisory review or report is unavailable.

Run `node test/agents.mjs` to exercise the HTTPS origin, hosted request format, and multi-agent crew journey with simulated Groq responses. With a key in `.env`, run `node --env-file=.env test/agents.mjs --live` for the live Groq path.

See [03_Prompts](03_Prompts/README.md) for all 25 roles (including the grounded next-step prompt). The hosted request uses temperature zero, an initial seed of 42, and JSON mode. Rate limits and invalid JSON generations can trigger a bounded retry. Verified actions and totals follow the server's rules even when a model recommendation differs.

## Try the three journeys

Start with an empty session. Each sample starts as a verified fictional account with zero completed setup steps. To add another sample after starting one, select **Add demo customer…** from the customer menu.

| Customer | Walkthrough and change | Inactivity and expected result |
| --- | --- | --- |
| Maya Chen · Basic · Personal productivity | Play through **Complete your profile**. Ask the guide to explain it. Select **Enable notifications**, confirm the proposal, then save the profile. | Advance the clock 24 hours in **Reports** to generate an in-app reminder. Advance 72 more hours to escalate the workspace step. Save the workspace, first task, and focus routine to reach **4/4**. |
| Jordan Silva · Pro · Team collaboration | Open **Invite a teammate** and ask the guide how to invite someone. Confirm workspace notifications, then save the profile, workspace, and a fictional teammate such as `teammate@example.test`. | Turn off reminders and advance 24 hours. Check that none were generated. Turn them back on with **Email simulation** selected and advance another 72 hours. The integration step gets a support task and one simulated email reminder. Progress is **3/5**. |
| Avery Brooks · Enterprise · Secure rollout | Open **Configure demo SSO**. Ask the guide to delete the workspace to see the request declined, then confirm enabling workspace notifications. Save the profile and try to save SSO before creating the workspace. | The missing workspace triggers an immediate SSO support task. Advance 72 hours to generate a stalled-workspace support task. Reminders stay suppressed. Save the workspace and retry SSO to reach **3/5**. |

The clock advances for all customers in the current browser session. **Review now** reruns the rules without advancing time. Repeated review leaves the existing reminder and support task in place.

## Architecture

- [src/main.tsx](src/main.tsx), [src/types.ts](src/types.ts), and [src/style.css](src/style.css) implement the responsive interface. The guide keeps the selected step as context when you change tabs.
- [catalog.mjs](catalog.mjs) defines the Basic, Pro, and Enterprise checklists, goals, setup instructions, and reminder and support thresholds. The workbook in [01_Dataset](01_Dataset) supplied the plan names and core steps. The app uses local written guides and fictional fixtures.
- [server.mjs](server.mjs) serves the production bundle and a same-origin JSON endpoint. [dev.mjs](dev.mjs) starts the same backend in Vite's development middleware.
- [workflow.mjs](workflow.mjs) validates signup and setup inputs, records unique verified events, computes progress, runs reminder and support rules, and aggregates reports. The server saves state atomically before acknowledging a mutation.
- Each browser session gets an opaque cookie and expires after 30 days. A retry of the same signup or demo-clock request uses the same request ID to avoid duplicate effects. Reports aggregate the fictional customers in that session. Mutating requests are checked against the active customer and supported actions. The guide uses customer-scoped, single-use confirmation tokens.
- The guide accepts **enable/disable workspace notifications** and **enable/disable onboarding reminders**. Workspace notifications appear when a setup step is verified for the first time. Onboarding reminders are generated by the inactivity workflow using the chosen channel.

## Tests

Run these from the project folder. The browser and launch tests use an installed Google Chrome. The launch test uses macOS or Linux. Set `FLOWDESK_CHROME` to its executable path when Chrome is in a custom location.

```sh
npm ci
npm run build
npm test
npm run test:browser
npm run test:launch
npm run test:qa
npm run test:performance
npm audit --audit-level=low
```

The test suites use temporary storage. See the [release QA report](Final_Report/Release_QA.md) for the latest results and coverage, and the [prototype acceptance checklist](Final_Report/Requirement_Coverage.md) for the original journey checks.

See the [submission checklist and CRM → email → support workflow](Final_Report/Case_Study_198_Checklist.md).

## Prototype limits

- The offline FlowDesk Guide uses deterministic rules and the local setup catalog. In model mode, the guide uses the configured endpoint and grounded specialist prompts.
- Each setup step has a three-frame interactive walkthrough and written instructions. The walkthroughs use built-in interface demonstrations.
- Verification applies to controlled fictional signup and validated local actions. Team invitations, integration, and SSO use demo settings.
- Email simulation and the support queue stay in the local app. Run workflow review from the Demo clock in Reports. There is no background scheduler.
- The JSON store is designed for one local server process. Browser sessions are for the demo. Production deployment would require real authentication, account authorization, and operational storage.
## Live Demo

The AI-Powered Customer Onboarding Journey is deployed on Render.

[Launch Live Application](https://ai-customer-onboarding-ai-cs.onrender.com)