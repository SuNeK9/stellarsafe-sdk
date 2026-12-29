/**
 * Download the treasury wasm pinned in contract.lock.json into test/fixtures.
 *
 *   npm run sync:contract
 *
 * The file is replaced only if its SHA-256 matches the lock file. To move to
 * a new contract release, edit `tag` and `wasm.sha256` in the lock file (the
 * hash is in the release's SHA256SUMS), then run this again.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export interface ContractLock {
  repository: string;
  tag: string;
  wasm: { asset: string; sha256: string };
}

/** Parse and validate the lock file, so a typo fails here and not as a confusing download error. */
export function parseLock(json: string): ContractLock {
  const lock = JSON.parse(json) as Partial<ContractLock> | null;
  const check = (field: string, value: unknown, pattern: RegExp): string => {
    if (typeof value !== "string" || !pattern.test(value)) {
      throw new Error(`contract.lock.json: invalid ${field}: ${JSON.stringify(value)}`);
    }
    return value;
  };
  return {
    repository: check("repository", lock?.repository, /^[\w.-]+\/[\w.-]+$/),
    tag: check("tag", lock?.tag, /^v\d[\w.-]*$/),
    wasm: {
      asset: check("wasm.asset", lock?.wasm?.asset, /^[\w-]+\.wasm$/),
      sha256: check("wasm.sha256", lock?.wasm?.sha256, /^[0-9a-f]{64}$/),
    },
  };
}

/** Download the pinned wasm to `destination`. Throws, leaving the file as it was, on any mismatch. */
export async function syncContractWasm(
  lock: ContractLock,
  destination: string | URL,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const url = `https://github.com/${lock.repository}/releases/download/${lock.tag}/${lock.wasm.asset}`;
  const response = await fetchFn(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`Download failed with HTTP ${response.status}: ${url}`);

  const wasm = new Uint8Array(await response.arrayBuffer());
  const actual = createHash("sha256").update(wasm).digest("hex");
  if (actual !== lock.wasm.sha256) {
    throw new Error(
      `SHA-256 mismatch for ${url}\n  expected ${lock.wasm.sha256}\n  received ${actual}\nThe fixture was not changed.`,
    );
  }
  writeFileSync(destination, wasm);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = new URL("../", import.meta.url);
  const lock = parseLock(readFileSync(new URL("contract.lock.json", root), "utf8"));
  await syncContractWasm(lock, new URL(`test/fixtures/${lock.wasm.asset}`, root));
  console.log(`Synced ${lock.wasm.asset} from ${lock.repository} ${lock.tag}`);
  console.log(`SHA-256 ${lock.wasm.sha256} verified`);
}
