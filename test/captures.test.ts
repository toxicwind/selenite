import { describe, test, expect, beforeAll, afterAll } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listCaptures, readCapture, findEntries, REDACTED } from "../src/captures.js";

// fixture HAR: one google key-mgmt call + one ws-frame entry + one exa call
const HAR = {
  log: {
    entries: [
      {
        startedDateTime: "2026-10-31T06:00:00.000Z",
        request: { method: "POST", url: "https://apikeys.googleapis.com/v2/projects/654595778272/locations/global/keys:a53fd?key=a", headers: [ { name: "authorization", value: "Bearer SEKRIT" }, { name: "content-type", value: "application/json" } ], postData: { text: "{\"displayName\":\"Gemini API Key\"}" } },
        response: { status: 200, content: { text: "{\"name\":\"projects/654595778272/keys/a53fd\"}" } },
      },
      {
        startedDateTime: "2026-10-31T06:01:00.000Z",
        request: { method: "GET", url: "https://aistudio.google.com/backend-api/session", headers: [ { name: "cookie", value: "SID=xyz; HSID=abc" } ] },
        response: { status: 401, content: { text: "unauthorized" } },
      },
    ],
  },
};

let dir = "";

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "selenite-test-"));
  // estate loggy-bridge SSOT dir names
  mkdirSync(join(dir, "loggy-incoming"));
  mkdirSync(join(dir, "loggy-done"));
  writeFileSync(join(dir, "loggy-incoming", "20261031T060000Z-pixel.har"), JSON.stringify(HAR));
  writeFileSync(join(dir, "loggy-done", "20261028T002219Z-loggy-test.jsonl"), JSON.stringify({ ts: "2026-10-28T00:22:19Z", endpoint: "/search", ok: true, query: "test" }));
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("cap-list", () => {
  test("lists pending + done with kind", () => {
    const l = listCaptures(dir);
    expect(l.pending.map((f) => f.name)).toEqual(["20261031T060000Z-pixel.har"]);
    expect(l.done.map((f) => f.name)).toEqual(["20261028T002219Z-loggy-test.jsonl"]);
    expect(l.pending[0].kind).toBe("har");
  });
});

describe("cap-read", () => {
  test("parses HAR entries with redacted secrets by default", () => {
    const c = readCapture(join(dir, "loggy-incoming", "20261031T060000Z-pixel.har"), dir);
    expect(c.entries.length).toBe(2);
    expect(c.entries[0].request.headers[0].value).toBe(REDACTED);
    expect(c.entries[0].response.status).toBe(200);
  });
  test("showSecrets=false keeps values", () => {
    const c = readCapture(join(dir, "loggy-incoming", "20261031T060000Z-pixel.har"), dir, true);
    expect(c.entries[0].request.headers[0].value).toBe("Bearer SEKRIT");
  });
});

describe("cap-find", () => {
  test("url regex search finds the apikeys call with auth header present", () => {
    const hits = findEntries(dir, { url: /apikeys\.googleapis\.com/ });
    expect(hits.length).toBe(1);
    expect(hits[0].file).toContain("pixel.har");
    expect(hits[0].entry.request.method).toBe("POST");
    expect(hits[0].hasAuthHeader).toBe(true);
  });
  test("status filter works", () => {
    expect(findEntries(dir, { status: 401 }).length).toBe(1);
    expect(findEntries(dir, { status: 200 }).length).toBe(1);
  });
});
