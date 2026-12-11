export const isEdithRequest = (message: string) => /^\/(?:edith|agent)(?:\s|$)/i.test(message.trim());
export const isPublicToolRequest = (message: string) =>
  /^\/(?:edith|agent|mcp|github|docs)(?:\s|$)/i.test(message.trim());
export const edithBody = (message: string) => message.trim().replace(/^\/(?:edith|agent)(?=\s|$)\s*/i, "");
export const publicToolTrace = (label: string) => /^(?:MCP|Agent|Edith 1|Harness) ·/.test(label);

export function toEdithMessage(draft: string) {
  const text = draft.trim();
  return !text || isPublicToolRequest(text) ? text : "/edith " + text;
}
