import type { McpClient } from '../core/mcp.js';
import { oneLine } from '../util.js';
import { clipMiddle } from './util.js';
import type { Tool } from './types.js';

function safeName(s: string): string {
  return s.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
}

export function mcpTools(client: McpClient): Tool[] {
  return client.tools.map((info) => {
    const schema = { ...(info.inputSchema ?? {}) } as Record<string, unknown>;
    delete schema.$schema;
    if (schema.type !== 'object') schema.type = 'object';
    if (!schema.properties) schema.properties = {};
    return {
      name: safeName(`mcp__${client.name}__${info.name}`),
      label: client.name,
      description: `[${client.name}] ${info.description ?? info.name}`.slice(0, 1000),
      schema,
      access: () => ({ kind: 'mcp', subject: `${client.name}.${info.name}` }),
      describe: (input) => `${info.name} ${oneLine(JSON.stringify(input), 70)}`,
      async run(input, ctx) {
        const res = await client.call(info.name, input, ctx.signal);
        return { text: clipMiddle(res.text, 40_000) || '(no output)', isError: res.isError, summary: res.isError ? 'error' : 'ok' };
      },
    } satisfies Tool;
  });
}
