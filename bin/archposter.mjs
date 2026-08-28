#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { profileToD2, scopeProfile } from "../mappers/to-d2.mjs";

const [, , cmd, ...rest] = process.argv;

function flag(args, name) {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
}

function printAndExit(obj, code = 0) {
  console.log(JSON.stringify(obj, null, 2));
  process.exit(code);
}

function findD2() {
  const probe = spawnSync("d2", ["--version"], { encoding: "utf8" });
  return probe.error ? null : probe.stdout.trim();
}

function cmdDoctor() {
  const report = { node: process.version, checks: [] };
  const nodeMajor = Number(process.version.replace(/^v/, "").split(".")[0]);
  report.checks.push({ name: "node >= 18", ok: nodeMajor >= 18 });

  const d2Version = findD2();
  report.checks.push({
    name: "d2 CLI installed",
    ok: Boolean(d2Version),
    detail: d2Version ?? "not found on PATH; install with: brew install d2 (see https://d2lang.com/tour/install)",
  });

  const ok = report.checks.every((c) => c.ok);
  printAndExit(report, ok ? 0 : 1);
}

function readProfile(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    printAndExit({ error: `cannot read/parse ${file}: ${e.message}` }, 1);
  }
}

function cmdRender(args) {
  const file = args[0];
  if (!file) {
    printAndExit(
      {
        error:
          "usage: archposter render <profile.json> --out <diagram.svg|.png|.pdf> " +
          "[--title <title>] [--theme <id>] [--layout dagre|elk] [--direction down|right] " +
          "[--scope <moduleId>] [--sketch] [--keep-d2 <file.d2>]",
      },
      1
    );
  }
  const out = flag(args, "--out");
  if (!out) printAndExit({ error: "--out <diagram.svg|.png|.pdf> is required" }, 1);

  const title = flag(args, "--title");
  // Theme 4 (Cool Classics) is the only one tested here that both respects our custom
  // per-shape fill colors AND keeps label text legible against them — theme 303 (C4),
  // tried first for its software-architecture branding, renders labels in a low-contrast
  // color that's nearly invisible against our light fills. Re-check this default if the
  // installed d2 version's theme palettes change.
  const theme = flag(args, "--theme") ?? "4";
  const layout = flag(args, "--layout") ?? "elk";
  const direction = flag(args, "--direction");
  const scope = flag(args, "--scope");
  const sketch = args.includes("--sketch");
  const keepD2 = flag(args, "--keep-d2");

  if (!findD2()) {
    printAndExit(
      { error: "d2 CLI not found on PATH — run `archposter doctor` for the install hint" },
      1
    );
  }

  let profile = readProfile(file);
  if (!Array.isArray(profile.modules) || profile.modules.length === 0) {
    printAndExit({ error: "profile.modules must be a non-empty array — this is not a validated archatlas profile" }, 1);
  }

  let script;
  try {
    let defaultTitle;
    if (scope) {
      profile = scopeProfile(profile, scope);
      const scopedName = profile.modules.find((m) => m.id === scope)?.name ?? scope;
      defaultTitle = `${profile.project.name} — ${scopedName}`;
    }
    script = profileToD2(profile, { title: title ?? defaultTitle, direction });
  } catch (e) {
    printAndExit({ error: e.message }, 1);
  }

  const workDir = mkdtempSync(join(tmpdir(), "archposter-"));
  const d2Path = keepD2 ? resolve(keepD2) : join(workDir, "diagram.d2");
  writeFileSync(d2Path, script);

  const d2Args = [d2Path, resolve(out), "--layout", layout];
  if (theme) d2Args.push("--theme", theme);
  if (sketch) d2Args.push("--sketch");
  if (layout === "elk") {
    // D2's ELK default (40) crowds labels where several edges converge, per a real
    // render of a 15-module profile with genuine cross-module traffic — raised as the
    // default rather than left for every caller to rediscover. No equivalent knob exists
    // for "spacing between disconnected components" (checked `d2 layout elk --help`
    // directly against the installed binary) — that problem is solved in the mapper's
    // own grid-banding instead, not here.
    d2Args.push("--elk-edgeNodeBetweenLayers", "80");
  }

  const result = spawnSync("d2", d2Args, { encoding: "utf8" });
  rmSync(workDir, { recursive: true, force: true });

  if (result.status !== 0) {
    printAndExit(
      { error: "d2 render failed", stderr: result.stderr?.trim(), d2Script: keepD2 ? d2Path : undefined },
      1
    );
  }

  printAndExit({
    wrote: resolve(out),
    modules: profile.modules.length,
    relationships: (profile.relationships ?? []).length,
    layout,
    ...(scope ? { scope } : {}),
    ...(keepD2 ? { d2Script: d2Path } : {}),
  });
}

function usage() {
  console.log(`archposter <command>

  doctor                check node/d2 prerequisites
  render <profile.json> render an archatlas project-profile.json into one static diagram
                         --out <file.svg|.png|.pdf>   required
                         [--title <title>]
                         [--theme <id>]                default: 4 (Cool Classics); see: d2 themes
                         [--layout dagre|elk]           default: elk
                         [--direction down|right]       default: right
                         [--scope <moduleId>]           render only that module + its
                                                         full descendant subtree (the
                                                         "business logic" detail diagram)
                         [--sketch]                     hand-drawn look
                         [--keep-d2 <file.d2>]          also save the intermediate D2 script

archposter takes the same project-profile.json archatlas produces and renders it with D2
instead of archify — a different, independent visual identity, no archify dependency.`);
  process.exit(1);
}

switch (cmd) {
  case "doctor":
    cmdDoctor();
    break;
  case "render":
    cmdRender(rest);
    break;
  default:
    usage();
}
