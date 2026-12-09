import { expect, test } from '@playwright/test'
import { mcpConfigJson } from '../src/mcp'

test('The MCP file names the server, its URL and the bearer token', () => {
  const text = mcpConfigJson({ url: 'https://mcp.example.com/mcp', token: 'secret-token' })
  expect(JSON.parse(text)).toEqual({
    mcpServers: {
      rostudio: {
        type: 'http',
        url: 'https://mcp.example.com/mcp',
        headers: { Authorization: 'Bearer secret-token' },
      },
    },
  })
  // A file ending in a newline is kind to every text editor.
  expect(text.endsWith('\n')).toBe(true)
})
