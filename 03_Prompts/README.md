# FlowDesk agent prompts

Each role below has a complete role prompt. Every invocation prepends [shared.md](shared.md), which defines common instructions and the JSON response contract. [The server-side runner](../agents/runtime.mjs) loads these files. Restart FlowDesk after editing them because the runner caches prompts in memory.

## Chat roles

| Agent | Responsibility |
|---|---|
| [Router](router.md) | Chooses an available specialist for the customer's question. |
| [Overview](overview.md) | Explains features and handles requests outside supported actions. |
| [Signup](signup.md) | Explains demo accounts, plans, goals and verification. |
| [Progress](progress.md) | Explains verified progress and recommends the first unfinished step. |
| [Preferences](preferences.md) | Explains notifications, reminders, and reminder frequency (24, 48, or 72 hours) and proposes supported changes. |
| [Support](support.md) | Offers the local support route. |
| [Recovery](recovery.md) | Explains setup errors and prerequisites. |
| [Reports](reports.md) | Explains metrics and the demo clock. |

## Setup-step roles

| Agent | Responsibility |
|---|---|
| [Profile](step-profile.md) | Help with the display name and verified save. |
| [Workspace](step-workspace.md) | Help create a workspace and explain its prerequisites for later steps. |
| [First task](step-task.md) | Help enter and save a task title. |
| [Teammate](step-team.md) | Explain the workspace and fictional email requirements. |
| [Integration](step-integration.md) | Explain the built-in activity feed. |
| [Admin controls](step-admin.md) | Explain invitation permissions. |
| [SSO](step-sso.md) | Explain demo single sign-on, its failure and recovery. |
| [Focus routine](step-routine.md) | Explain daily and weekly personal task reviews. |
| [Team board](step-board.md) | Explain the available board layouts. |
| [Security review](step-review.md) | Explain the available review intervals. |

## Inactivity, summary, and workflow-crew roles

| Agent | Responsibility |
|---|---|
| [Reminder review](reminder-review.md) | Recommends a reminder based on verified inactivity and the customer's preferences. |
| [Support review](support-review.md) | Recommends a support case based on verified inactivity. |
| [Grounded next-step](grounded-next-step.md) | **Grounded next-step prompt** generating a concise onboarding summary and verified next-step recommendation with help link. |
| [CRM sync](crm-sync.md) | Syncs and summarizes verified account stage, plan features, goal, and step counts for the CRM record. |
| [Email composer](email-composer.md) | Composes tailored onboarding checklist emails (with help links) and inactivity reminders. |
| [Task triage](task-triage.md) | Assigns priority and owner team with grounded blocker notes for support tasks. |
| [Cohort analyst](cohort-analyst.md) | Measures overall checklist completion and onboarding support needs from verified report totals. |

In model mode, chat goes to the router and then to a specialist. Every workflow mutation runs a multi-agent crew: signup invokes `signup`, `grounded-next-step`, `crm-sync`, and `email-composer`; step saves/failures invoke `step-<id>` or `recovery`, `grounded-next-step`, `crm-sync`, and `task-triage` on critical failures; and clock reviews invoke `reminder-review` and `support-review` per customer alongside `reports`, `crm-sync`, `task-triage`, and `cohort-analyst`.

The server applies the documented rules and preserves verified events, confirmation tokens, and totals. Successful action responses include the multi-agent crew trace. See the [Render deployment instructions](../README.md#deploy-the-hosted-agent-demo-on-render).
