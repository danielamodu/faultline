// AI Connect client singleton and per-session MCP tool source factory.

import { AiConnect, McpToolSource } from '@tensorpass/aiconnect';

const siteKey = import.meta.env.VITE_TENSORPASS_SITE_KEY as string | undefined;

export const aiConnectClient = new AiConnect(
  siteKey && siteKey.trim().length > 0 ? { siteKey: siteKey.trim() } : undefined,
);

export function createSessionTools(sessionId: string): McpToolSource {
  const url = `${window.location.origin}/api/mcp?session=${encodeURIComponent(sessionId)}`;
  return new McpToolSource(url);
}
