import type { McpSettings } from './types'

/**
 * The .mcp.rostudio.json a coding tool reads: one HTTP server named after the
 * app, with the place's URL and bearer token.
 */
export function mcpConfigJson(settings: McpSettings): string {
  return (
    JSON.stringify(
      {
        mcpServers: {
          rostudio: {
            type: 'http',
            url: settings.url,
            headers: { Authorization: `Bearer ${settings.token}` },
          },
        },
      },
      null,
      2,
    ) + '\n'
  )
}
