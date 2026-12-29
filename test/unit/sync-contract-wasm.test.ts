import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ContractLock,
  parseLock,
  syncContractWasm,
} from "../../scripts/sync-contract-wasm.js";

const RELEASED = "released wasm";
const lock: ContractLock = {
  repository: "owner/contracts",
  tag: "v1.2.3",
  wasm: {
    asset: "treasury.wasm",
    sha256: createHash("sha256").update(RELEASED).digest("hex"),
  },
};

describe("syncContractWasm", () => {
  let dir: string;
  let fixture: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "sync-contract-"));
    fixture = join(dir, "treasury.wasm");
    writeFileSync(fixture, "previous");
  });
  afterEach(() => rmSync(dir, { recursive: true }));

  it("downloads the pinned release asset", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => new Response(RELEASED));
    await syncContractWasm(lock, fixture, fetchFn);
    expect(fetchFn.mock.calls[0]?.[0]).toBe(
      "https://github.com/owner/contracts/releases/download/v1.2.3/treasury.wasm",
    );
    expect(readFileSync(fixture, "utf8")).toBe(RELEASED);
  });

  it("fails and keeps the fixture when the hash differs", async () => {
    await expect(
      syncContractWasm(lock, fixture, async () => new Response("tampered")),
    ).rejects.toThrow(/SHA-256 mismatch/);
    expect(readFileSync(fixture, "utf8")).toBe("previous");
  });

  it("fails and keeps the fixture when the release is missing", async () => {
    await expect(
      syncContractWasm(lock, fixture, async () => new Response("", { status: 404 })),
    ).rejects.toThrow(/HTTP 404/);
    expect(readFileSync(fixture, "utf8")).toBe("previous");
  });
});

describe("parseLock", () => {
  it("accepts a valid lock file", () => {
    expect(parseLock(JSON.stringify(lock))).toEqual(lock);
  });

  it.each([
    ["repository", { ...lock, repository: "https://example.com/x" }],
    ["tag", { ...lock, tag: "main" }],
    ["wasm.asset", { ...lock, wasm: { ...lock.wasm, asset: "../treasury.wasm" } }],
    ["wasm.sha256", { ...lock, wasm: { ...lock.wasm, sha256: "abc" } }],
    ["repository", {}],
  ])("rejects an invalid %s", (field, value) => {
    expect(() => parseLock(JSON.stringify(value))).toThrow(`invalid ${field}`);
  });
});
