export interface Preferences {
  reminders: boolean;
  channel: string;
  reminderHours?: number;
}

export interface Step {
  id: string;
  title: string;
  description: string;
  label: string;
  example: string;
  event: string;
  choices?: string[];
  helpUrl?: string;
  instructions: string;
  done: boolean;
}

export interface CustomerSummary {
  id: string;
  name: string;
  plan: string;
}

export interface Customer extends CustomerSummary {
  goal: string;
  planFeatures?: string[];
  verified: boolean;
  createdAt: number;
  status: string;
  completed: number;
  checklist: Step[];
  next?: Step;
  settings: Record<string, string>;
  notifications: boolean;
  preferences: Preferences;
  workspaceNotices: { step: string; title: string; timestamp: number }[];
  summary?: { summary: string; recommendation: string; nextStepId: string | null; grounded: boolean };
}

interface Aggregate {
  customers: number;
  completed: number;
  total: number;
  rate: number;
}

export interface AgentCrewStep {
  agent: string;
  message: string;
}

export interface EmailRecord {
  id: string;
  customerId: string;
  type: string;
  subject: string;
  body: string;
  checklist: { id: string; title: string; helpUrl?: string; done: boolean }[];
  planFeatures?: string[];
  timestamp: number;
  status: string;
}

export interface CrmRecord {
  customerId: string;
  name: string;
  plan: string;
  planFeatures?: string[];
  goal: string;
  stage: string;
  completed: number;
  total: number;
  lastEvent: string;
  syncedAt: number;
  note: string;
}

export interface State {
  clock: number;
  thresholds: { reminderHours: number; supportHours: number };
  customers: CustomerSummary[];
  customer: Customer | null;
  catalog: {
    fixtures: (Preferences & { name: string; plan: string; goal: string })[];
    plans: string[];
    planFeatures?: Record<string, string[]>;
    goals: string[];
    channels: string[];
    reminderCadences?: number[];
  };
  support: {
    id: string; title: string; customerId: string; reason: string; evidence: string;
    detectedAt: number; context: string; status: string;
    priority?: string; ownerTeam?: string; triageNote?: string;
  }[];
  reminders: { id: string; text: string; channel: string; timestamp: number }[];
  emails?: EmailRecord[];
  crm?: CrmRecord[];
  cohortInsight?: string;
  events: { id: string; type: string; timestamp: number; validation: string }[];
  report: Aggregate & {
    stalled: number; support: number; reminders: number;
    plans: Record<string, Aggregate>; goals: Record<string, Aggregate>;
  };
  result?: Reply;
  agentModel?: string;
  agentActivity?: { agent?: string; message: string; crew?: AgentCrewStep[] };
}

export interface Reply {
  agent?: string;
  crew?: AgentCrewStep[];
  message?: string;
  proposal?: string;
  step?: string;
  support?: boolean;
}

export type Action =
  | ({ action: 'signup'; name: string; plan: string; goal: string } & Preferences)
  | { action: 'fixture'; index: number }
  | { action: 'switch'; id: string }
  | { action: 'save'; step: string; value: string }
  | ({ action: 'preferences' } & Preferences)
  | { action: 'advance'; hours: number }
  | { action: 'chat'; text: string; step: string }
  | { action: 'confirm'; token: string; decision: 'apply' | 'cancel' }
  | { action: 'support'; step: string };
