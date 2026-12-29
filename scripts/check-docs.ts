/**
 * Type-check the TypeScript code blocks in README.md, so they cannot drift
 * from the API.
 *
 *   npm run check:docs
 *
 * Each block is compiled as its own module. Names it uses without declaring
 * them (`client`, `safe`, `me`, …) come from the PRELUDE below.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const PRELUDE = `
import type * as sdk from "@stellarsafe/sdk";
import type { rpc } from "@stellar/stellar-sdk";
declare global {
  const client: sdk.StellarSafeClient;
  const safe: sdk.TreasuryClient;
  const ops: sdk.ConnectedTreasury;
  const tx: sdk.PreparedTransaction<bigint>;
  const signer: sdk.TransactionSigner;
  const wallet: sdk.TransactionSigner;
  const memberWallet: sdk.TransactionSigner;
  const relayerSigner: sdk.TransactionSigner;
  const kit: {
    getAddress(): Promise<{ address: string }>;
    signTransaction: sdk.TransactionSigner["signTransaction"];
  };
  const myRpcServer: rpc.Server;
  const wasm: Uint8Array;
  const proposalId: bigint;
  const startLedger: number;
  const [USDC, me, cfo, treasurer, security, vendor, id, secret]: string[];
  const [memberAddress, relayerAddress, metadataHash, signedXdr]: string[];
  const { parseAmount, formatAmount }: typeof sdk;
}
`;

const root = fileURLToPath(new URL("../", import.meta.url));
const readme = readFileSync(`${root}README.md`, "utf8");

/** Virtual files, with the README line each one starts at. */
const files = new Map<string, { text: string; line: number }>();
files.set(`${root}prelude.ts`, { text: PRELUDE, line: 0 });
for (const block of readme.matchAll(/^```ts\n([\s\S]*?)^```$/gm)) {
  const line = readme.slice(0, block.index).split("\n").length;
  files.set(`${root}readme-${line}.ts`, { text: `${block[1]}\nexport {};\n`, line });
}

const { config } = ts.readConfigFile(`${root}tsconfig.json`, ts.sys.readFile);
const { options } = ts.parseJsonConfigFileContent(config, ts.sys, root);
const checkOptions: ts.CompilerOptions = {
  ...options,
  noEmit: true,
  // Snippets declare things only to show them, and index arrays in the prelude.
  noUnusedLocals: false,
  noUncheckedIndexedAccess: false,
};
const host = ts.createCompilerHost(checkOptions);
const { fileExists, readFile, getSourceFile } = host;
host.fileExists = (name) => files.has(name) || fileExists(name);
host.readFile = (name) => files.get(name)?.text ?? readFile(name);
host.getSourceFile = (name, target, ...rest) => {
  const file = files.get(name);
  return file
    ? ts.createSourceFile(name, file.text, target)
    : getSourceFile.call(host, name, target, ...rest);
};

const program = ts.createProgram([...files.keys()], checkOptions, host);
const errors = [...files].flatMap(([name, { line }]) => {
  const source = program.getSourceFile(name);
  return ts.getPreEmitDiagnostics(program, source).map((d) => {
    const at =
      source && d.start !== undefined ? source.getLineAndCharacterOfPosition(d.start) : null;
    const where = line === 0 ? "prelude" : `README.md:${line + 1 + (at?.line ?? 0)}`;
    return `${where} ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`;
  });
});
if (files.size < 2) errors.push("No code blocks found in README.md");
if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Checked ${files.size - 1} code blocks in README.md`);
}
