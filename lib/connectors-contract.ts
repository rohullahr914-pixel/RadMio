export const providers = ['calendar', 'whatsapp', 'mcp', 'api', 'webhook'] as const;
export type Provider = typeof providers[number];
export const providerNames = {
  calendar: 'Google Calendar',
  whatsapp: 'WhatsApp Business',
  mcp: 'MCP server',
  api: 'External API',
  webhook: 'Signed webhook',
} as const;

export type Proposal = {
  provider: Provider;
  text: string;
  to?: string;
  start?: string;
  minutes?: number;
};
export type IntegrationState = {
  provider: Provider;
  available: boolean;
  linked: boolean;
  target?: string;
  label?: string;
  saved?: string;
  verified?: boolean;
};
export type ActionView = {
  id: string;
  status: string;
  created: string;
  active: boolean;
  label: string;
  draft: Proposal;
};
export type Marketplace = {
  role: string;
  live: boolean;
  encrypted: boolean;
  voice: boolean;
  settings: IntegrationState[];
  actions: ActionView[];
};
