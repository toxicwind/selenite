<div align="center">

# 💎 selenite

### Transparent capture/inspect MCP — PacketProwler + Loggy traffic, agent-callable, focus-free

[![estate](https://img.shields.io/badge/toxicwind-estate-blue?style=for-the-badge)](https://github.com/toxicwind) ![geode](https://img.shields.io/badge/pen-geode-purple?style=for-the-badge) ![MCP](https://img.shields.io/badge/MCP-server-orange?style=for-the-badge)

</div>

**Why:** the architect's capture stack (Firefox extensions `packet-prowler@jojinjohn` — Request Oracle: `<all_urls>` webRequest recorder with WS frames, replay engine, imported-traffic intake; `loggy@devtools-extension` v1.5 — console+network HAR export) produces captures that agents could never reach without grabbing screen focus. **Files are the interface** (loggy-bridge doctrine): selenite reads the drop dirs and the extension storage directly — zero focus, zero taps.

## Tools

| Tool | Job |
|---|---|
| `cap-list` | pending (`loggy-incoming`) + processed (`loggy-done`) captures, classified har/jsonl |
| `cap-read` | one capture → normalized entries; **secrets redacted by default** (`authorization`/`cookie`/`x-goog-api-key`/… → `«redacted»`) |
| `cap-find` | regex-URL / method / status search across ALL captures; `hasAuthHeader` flag per hit |
| `cap-replay` | replay a captured request from the host — fail-fast deadline (hft-latency doctrine, default 8s); credentials re-injected only with `showSecrets=true` |

## Drop-dir interface (borrowed from loggy-bridge skill)

- `~/.cache/shingle/loggy-incoming/` — drop any `*.har` / `*.jsonl` here (Loggy's export button, PacketProwler's traffic import, adb pull — whatever)
- `~/.cache/shingle/loggy-done/` — processed archive
- `SELENITE_ROOT` overrides the root

## Extension storage lane (host Firefox)

PacketProwler persists everything in Firefox extension storage (`browser-extension-data/packet-prowler@jojinjohn/`, storage/default `moz-extension+++<uuid>/idb/*.sqlite`). Its `db.storeImportedTraffic` shape = the import contract; direct DB reads = the pull lane (TDD: `test/captures.test.ts`).

## Dev

```sh
bun install && bun test          # hermetic fixtures, 5 tests
bun src/server.ts                # stdio MCP
```

Registered as thresher upstream `selenite` (stdio). BSD-style estate rules apply: never commit captures — they carry session cookies.
