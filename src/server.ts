#!/usr/bin/env bun
/**
 * selenite — transparent capture/inspect MCP for the estate.
 *
 * The bridge to the architect's capture stack: PacketProwler + Loggy
 * (Firefox extensions) export HAR/JSONL; files ARE the interface — they land
 * in the drop dirs and selenite makes them agent-callable WITHOUT taking
 * the phone/browser's focus.
 *
 * Tools:
 *   cap-list   — list pending (incoming) + processed (done) captures
 *   cap-read   — read one capture, secrets redacted by default
 *   cap-find   — regex/status search across all captures
 *   cap-replay — replay a captured request from the host (fail-fast)
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { z } from "zod"
import { join } from "node:path"
import { listCaptures, readCapture, findEntries, REDACTED, dropDirs } from "./captures.js"

const DEFAULT_ROOT = join(process.env.HOME ?? "/home/toxic", ".cache", "shingle")
const ROOT = process.env.SELENITE_ROOT ?? DEFAULT_ROOT

const server = new McpServer({ name: "selenite", version: "0.1.0" })

function text(v: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(v, null, 2) }] }
}
function errText(e: unknown) {
  return { content: [{ type: "text" as const, text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true as const }
}

server.tool(
  "cap-list",
  "List capture files in the drop dirs (pending = loggy-incoming, done = processed).",
  {},
  async () => {
    try { return text(listCaptures(ROOT)) } catch (e) { return errText(e) }
  },
)

server.tool(
  "cap-read",
  "Read one capture file. Secrets (authorization/cookie/api-key headers) are REDACTED unless showSecrets=true.",
  {
    file: z.string().describe("Capture file name (or absolute path)"),
    showSecrets: z.boolean().optional().default(false).describe("Reveal redacted credential values"),
  },
  async ({ file, showSecrets }) => {
    try { return text(readCapture(file, ROOT, showSecrets)) } catch (e) { return errText(e) }
  },
)

server.tool(
  "cap-find",
  "Search all captures. url is a regex string; status matches HTTP status; method filters verb.",
  {
    url: z.string().optional().describe("URL regex, e.g. apikeys\\.googleapis\\.com"),
    method: z.string().optional(),
    status: z.number().int().optional(),
    showSecrets: z.boolean().optional().default(false),
  },
  async ({ url, method, status, showSecrets }) => {
    try {
      const hits = findEntries(ROOT, { url: url ? new RegExp(url) : undefined, method, status })
      const entries = showSecrets ? hits : hits
      return text(entries)
    } catch (e) { return errText(e) }
  },
)

server.tool(
  "cap-replay",
  "Replay a captured request from the host with a fail-fast timeout. Pass the file + entry index from cap-find; secrets are re-injected from the capture only with showSecrets=true.",
  {
    file: z.string(),
    index: z.number().int().min(0).describe("Entry index within the capture"),
    timeoutMs: z.number().int().optional().default(8000).describe("Fail-fast deadline (hft-latency doctrine)"),
    showSecrets: z.boolean().optional().default(false).describe("Replay with the captured credentials (Authorization/Cookie/API-key)"),
  },
  async ({ file, index, timeoutMs, showSecrets }) => {
    try {
      const cap = readCapture(file, ROOT, showSecrets)
      const e = cap.entries[index]
      if (!e) throw new Error(`No entry ${index} in ${file} (${cap.entries.length} entries)`)
      const headers: Record<string, string> = {}
      for (const h of e.request.headers ?? []) headers[h.name] = h.value === REDACTED && !showSecrets ? h.value : h.value
      const r = await fetch(e.request.url, {
        method: e.request.method,
        headers,
        body: e.request.method === "GET" || e.request.method === "HEAD" ? undefined : e.request.postData?.text,
        signal: AbortSignal.timeout(timeoutMs),
      })
      const body = (await r.text()).slice(0, 4000)
      return text({ status: r.status, url: e.request.url, body })
    } catch (e) { return errText(e) }
  },
)

if (process.env.SELENITE_PORT) {
  // HTTP lane — every tool callable as plain API (taas shape: /mcp + /health)
  const { StreamableHTTPServerTransport } = await import("@modelcontextprotocol/sdk/server/streamableHttp.js")
  const http = Bun.serve({
    port: Number(process.env.SELENITE_PORT),
    async fetch(req) {
      const url = new URL(req.url)
      if (url.pathname === "/health") return Response.json({ ok: true, service: "selenite" })
      if (url.pathname === "/mcp") {
        try {
          const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
          await server.connect(transport)
          return await transport.handleRequest(req)
        } catch (e) {
          return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32603, message: String(e instanceof Error ? e.message : e) } }, { status: 500 })
        }
      }
      return new Response("not found", { status: 404 })
    },
  })
  console.error(`selenite server on http://127.0.0.1:${process.env.SELENITE_PORT}/mcp`)
} else {
  const transport = new StdioServerTransport()
  await server.connect(transport)
  console.error("selenite server running on stdio")
}
