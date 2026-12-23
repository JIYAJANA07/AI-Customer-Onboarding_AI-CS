export const plans = {
  Basic: ['profile', 'workspace', 'task'],
  Pro: ['profile', 'workspace', 'team', 'integration'],
  Enterprise: ['profile', 'workspace', 'admin', 'sso'],
};

export const planFeatures = {
  Basic: ['Personal workspace', 'Task checklist tracking', 'In-app and email-simulation reminders', 'Interactive setup walkthroughs'],
  Pro: ['Shared team workspace', 'Teammate invitations', 'Activity feed integration', 'Collaborative team board layouts'],
  Enterprise: ['Admin invitation controls', 'Demo SSO identity verification', 'Scheduled security review cadence', 'Priority stall escalation'],
};

export const goals = {
  'Personal productivity': 'routine',
  'Team collaboration': 'board',
  'Secure rollout': 'review',
};

export const steps = Object.fromEntries([
  ['profile', 'Complete your profile', 'Make your name recognizable to the people you work with.', 'Display name', 'Riley Morgan', 'profile_completed'],
  ['workspace', 'Create your workspace', 'Give your projects a shared home in FlowDesk.', 'Workspace name', 'Studio Operations', 'workspace_created'],
  ['task', 'Create your first task', 'Capture a piece of work you can come back to.', 'Task title', 'Plan the first project', 'first_task_created'],
  ['team', 'Invite a teammate', 'Add an invitation to your demo workspace. Invitations stay local.', 'Demo email address', 'teammate@example.test', 'team_invited'],
  ['integration', 'Configure an integration', 'Connect the built-in demo activity feed to your workspace.', 'Demo feed', 'Activity feed', 'integration_configured', ['Activity feed']],
  ['admin', 'Set admin controls', 'Choose who can invite members in the demo workspace.', 'Invite permission', 'Admins only', 'admin_configured', ['Admins only', 'All members']],
  ['sso', 'Configure demo SSO', 'Validate the built-in identity provider against the workspace configuration.', 'Demo identity provider', 'FlowDesk Sandbox', 'sso_configured', ['FlowDesk Sandbox']],
  ['routine', 'Choose a focus routine', 'Set a cadence for reviewing your personal tasks.', 'Review cadence', 'Weekly', 'routine_saved', ['Daily', 'Weekly']],
  ['board', 'Choose a team board', 'Select how your team will organize shared work.', 'Board layout', 'By status', 'board_saved', ['By status', 'By owner']],
  ['review', 'Set a security review cadence', 'Set how often admins should review access.', 'Review cadence', 'Monthly', 'review_saved', ['Weekly', 'Monthly']],
].map(([id, title, description, label, example, event, choices]) => [id, {
  id, title, description, label, example, event, choices,
  helpUrl: `#step-${id}`,
  instructions: [
    ['team', 'integration', 'admin', 'sso'].includes(id) ? 'Create your workspace first.' : '',
    id === 'team' ? 'Use a fictional email address ending in @example.test.' : '',
    `Open the setup form and ${choices ? 'select' : 'enter a value such as'} “${example}” in ${label}, then save.`,
    'FlowDesk records completion after verifying the saved setting.',
  ].filter(Boolean).join(' '),
}]));

export const channels = ['In-app', 'Email simulation'];
export const reminderCadences = [24, 48, 72];
export const thresholds = { reminderHours: 24, supportHours: 72 };
