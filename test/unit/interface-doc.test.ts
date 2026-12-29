/** docs/CONTRACT_INTERFACE.md must name everything in the pinned contract. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { events, spec, udts } from "../helpers/spec.js";

const doc = readFileSync(new URL("../../docs/CONTRACT_INTERFACE.md", import.meta.url), "utf8");
const section = (title: string) => doc.split(`\n## ${title}\n`)[1]?.split("\n## ")[0] ?? "";
const firstColumn = (text: string) => [...text.matchAll(/^\| `(\w+)`/gm)].map((m) => m[1]).sort();

describe("docs/CONTRACT_INTERFACE.md", () => {
  it("lists every function with its arguments", () => {
    const functions = section("Functions");
    const names = spec.funcs().map((f) => f.name.toString());
    expect([...firstColumn(functions), "__constructor"].sort()).toEqual(names.sort());
    for (const f of spec.funcs()) {
      const line = functions.split("\n").find((l) => l.includes(`\`${f.name}`)) ?? "";
      for (const input of f.inputs) expect(line, `${f.name}`).toContain(`${input.name}: `);
    }
  });

  it("lists every type, field and variant", () => {
    const types = section("Types");
    for (const t of udts.values()) {
      const body = types.split(` ${t.name} {\n`)[1]?.split("\n}")[0] ?? "";
      const members = [...body.matchAll(/^ {4}(\w+)/gm)].map((m) => m[1]);
      expect(members, t.name).toEqual(
        (t.kind === "struct" ? t.fields : t.cases).map((member) => member.name),
      );
    }
  });

  it("lists every event and its fields", () => {
    const text = section("Events");
    expect(firstColumn(text)).toEqual([...events.keys()].sort());
    for (const [name, params] of events) {
      const line = text.split("\n").find((l) => l.startsWith(`| \`${name}\``)) ?? "";
      for (const p of params) expect(line, name).toContain(`\`${p.name}: `);
    }
  });

  it("lists every error code", () => {
    const rows = [...section("Error codes").matchAll(/^\| (\d+)\s+\| `(\w+)`/gm)];
    expect(rows.map((m) => [Number(m[1]), m[2]])).toEqual(
      spec.errorCases().map((e) => [e.value, e.name.toString()]),
    );
  });
});
