/**
 * selenite — transparent capture/inspect for the estate.
 *
 * captures.ts — the HAR/JSONL drop-dir interface. Files ARE the interface:
 * whatever captured them (PacketProwler, Loggy extension, adb pull) is
 * irrelevant. Redaction is DEFAULT-ON: secrets (authorization/cookie/api-key
 * headers) are replaced with a sentinel; showSecrets=true is opt-in.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";

export const REDACTED = "«redacted»";
export const SECRET_HEADER = /^(authorization|cookie|x-goog-api-key|x-api-key|x-mcp-token|proxy-authorization)$/i;

export interface CaptureFile {
  name: string
  kind: "har" | "jsonl" | "unknown"
  bytes: number
  mtimeMs: number
}

export function dropDirs(root: string): { incoming: string, done: string } {
  // estate loggy-bridge SSOT: ~/.cache/shingle/loggy-{incoming,done}
  return { incoming: join(root, "loggy-incoming"), done: join(root, "loggy-done") }
}

/** Classify + list capture files. Pending = unprocessed (incoming), done = archived. */
export function listCaptures(root: string): { pending: CaptureFile[], done: CaptureFile[] } {
  const { incoming, done } = dropDirs(root)
  return { pending: scan(incoming), done: scan(done) }
}

function scan(dir: string): CaptureFile[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => !f.startsWith("."))
    .map((f) => {
      const st = statSync(join(dir, f))
      return {
        name: f,
        kind: /\.har$/i.test(f) ? "har" : /\.jsonl$/i.test(f) ? "jsonl" : "unknown",
        bytes: st.size,
        mtimeMs: st.mtimeMs,
      } as CaptureFile
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
}

export interface CaptureEntry {
  startedDateTime?: string
  request: { method: string, url: string, headers: Array<{ name: string, value: string }>, postData?: { text?: string } }
  response: { status: number, content?: { text?: string } }
}

export interface CapturedFile {
  file: string
  kind: "har" | "jsonl"
  entries: CaptureEntry[]
}

function redactHeaders(headers: Array<{ name: string, value: string }>, showSecrets: boolean): Array<{ name: string, value: string }> {
  return headers.map((h) =>
    !showSecrets && SECRET_HEADER.test(h.name) ? { ...h, value: REDACTED } : h,
  )
}

/** Read one capture file (absolute path or drop-dir name) into normalized entries. */
export function readCapture(file: string, root?: string, showSecrets = false): CapturedFile {
  const path = isAbsolute(file) ? file : join(dropDirs(root ?? defaultRoot()).incoming, file)
  const raw = readFileSync(path, "utf8")
  if (/\.jsonl$/i.test(path)) {
    const entries = raw.split("\n").filter((l) => l.trim()).map((l) => {
      const r = JSON.parse(l)
      return {
        startedDateTime: r.ts,
        request: { method: r.method ?? "POST", url: r.endpoint ?? r.url ?? "", headers: [] },
        // no invented status: JSONL records aren't HTTP responses; status
        // filters must not match synthesized codes.
        response: { status: typeof r.status === "number" ? r.status : -1, content: { text: JSON.stringify(r).slice(0, 500) } },
      } as CaptureEntry
    })
    return { file: basename(path), kind: "jsonl", entries }
  }
  const j = JSON.parse(raw)
  const entries = (j.log?.entries ?? []).map((e: CaptureEntry) => ({
    ...e,
    request: { ...e.request, headers: redactHeaders(e.request?.headers ?? [], showSecrets) },
  }))
  return { file: basename(path), kind: "har", entries }
}

export interface EntryHit {
  file: string
  index: number
  entry: CaptureEntry
  hasAuthHeader: boolean
}

/** Search all captures: url regex, method, exact status. Fail-fast per file. */
export function findEntries(root: string, q: { url?: RegExp, method?: string, status?: number }): EntryHit[] {
  const { incoming, done } = dropDirs(root)
  const hits: EntryHit[] = []
  for (const dir of [incoming, done]) {
    for (const f of scan(dir)) {
      if (f.kind === "unknown") continue
      let cap: CapturedFile
      try { cap = readCapture(join(dir, f.name), root) } catch { continue }
      for (const [i, e] of cap.entries.entries()) {
        if (q.url && !q.url.test(e.request.url)) continue
        if (q.method && e.request.method.toUpperCase() !== q.method.toUpperCase()) continue
        if (q.status !== undefined && e.response.status !== q.status) continue
        hits.push({
          file: f.name,
          index: i,
          entry: e,
          // name-based: "carries a credential header" is a fact about the
          // capture, independent of display redaction.
          hasAuthHeader: (e.request.headers ?? []).some((h) => SECRET_HEADER.test(h.name)),
        })
      }
    }
  }
  return hits
}

function defaultRoot(): string {
  return join(process.env.HOME ?? "/home/toxic", ".cache", "shingle", "loggy-incoming", "..")
}
