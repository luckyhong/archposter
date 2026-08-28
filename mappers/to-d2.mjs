// Converts a validated archatlas project-profile.json into a D2 diagram script.
// This is a mechanical translation, not analysis — every shape and connection here
// already exists in the profile with real evidence; this file only decides how to draw
// it. See archatlas's own mappers/to-architecture.mjs for the sibling translation into
// archify's schema — the two mappers read the same input contract and never need to
// agree with each other, only with the profile.

// Fill/stroke per module kind, applied as *direct* per-shape style statements rather
// than via D2's `classes` block. Verified by direct repro (not a guess): a `classes`+
// `.class` assignment loses its fill/stroke the moment the shape becomes a connection
// endpoint — reproduced down to the minimal case of two shapes and one connection
// between them (https://d2lang.com behaves this way as of the installed v0.8.2; may be
// a D2 bug, but the practical fix is the same either way). Direct `style.fill`/
// `style.stroke` on the shape itself survives connections correctly, so that's what
// every module gets here instead.
const KIND_STYLE = {
  business: { fill: "#eef2ff", stroke: "#4338ca" },
  infrastructure: { fill: "#f0fdf4", stroke: "#15803d" },
  shared: { fill: "#fefce8", stroke: "#a16207" },
  external: { fill: "#f8fafc", stroke: "#94a3b8", dash: 3 },
};

// Same "what does this look like" keyword heuristic archatlas's own mapper uses for
// infrastructure modules — kept in sync deliberately, not re-derived from scratch, so a
// module classified as "the database" looks like a cylinder regardless of which renderer
// draws it.
const INFRA_KEYWORD_SHAPE = [
  [/database|(?:^|[^a-z])db(?:[^a-z]|$)|storage|persist/i, "cylinder"],
  [/queue|kafka|pubsub|event.?bus|messagebus/i, "queue"],
  [/auth|security|identity|oauth/i, "hexagon"],
  [/\bcloud\b|\baws\b|\boss\b|\bcdn\b|\bs3\b/i, "cloud"],
];

const ASYNC_RELATIONSHIP_KINDS = new Set(["publishes", "subscribes"]);

// D2 reserved top-level/board keywords a module id must not collide with, since we emit
// bare (unquoted) dotted paths — a module literally named "class" or "near" would be
// silently reinterpreted as a D2 directive instead of a shape. Reject early with a clear
// error rather than producing a diagram with a mysteriously missing or malformed node.
// "other" is reserved too, now that it's the synthetic grid-banding container id below.
const D2_RESERVED = new Set([
  "vars", "classes", "layers", "scenarios", "steps", "title", "near", "direction", "style", "other",
]);

const ORPHAN_CONTAINER_ID = "other";
const ORPHAN_CONTAINER_LABEL = "Other modules";

function q(text) {
  // D2 double-quoted strings: escape backslashes and quotes, keep it one line.
  return `"${String(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, " ")}"`;
}

function styleLines(path, style) {
  const out = [`${path}.style.fill: ${q(style.fill)}`, `${path}.style.stroke: ${q(style.stroke)}`, `${path}.style.stroke-width: 2`];
  if (style.dash) out.push(`${path}.style.stroke-dash: ${style.dash}`);
  return out;
}

// `orphanTopLevelIds`: top-level module ids that got routed into the synthetic "other"
// grid band (see computeOrphanTopLevelIds) instead of the free-flow layout. Every module
// nested under one of them needs "other." prepended to its path too.
function qualifiedPath(byId, id, orphanTopLevelIds) {
  const segments = [];
  let cur = byId.get(id);
  const seen = new Set();
  while (cur) {
    if (seen.has(cur.id)) throw new Error(`modules: parent chain starting at "${id}" cycles back to itself`);
    seen.add(cur.id);
    segments.unshift(cur.id);
    cur = cur.parent ? byId.get(cur.parent) : undefined;
  }
  if (orphanTopLevelIds?.has(segments[0])) segments.unshift(ORPHAN_CONTAINER_ID);
  return segments.join(".");
}

function topLevelAncestorId(byId, id) {
  let cur = byId.get(id);
  const seen = new Set();
  while (cur?.parent && byId.has(cur.parent) && !seen.has(cur.id)) {
    seen.add(cur.id);
    cur = byId.get(cur.parent);
  }
  return cur?.id ?? id;
}

// D2's free layout engines (dagre/elk) scatter disconnected subgraphs across large empty
// gaps — there is no "spacing between components" knob exposed for either, and the one
// D2 feature that could anchor unrelated shapes near each other (`near: <object>`) is a
// TALA-only feature the free engines don't support (confirmed against the installed d2
// binary's own `d2 layout elk` help output and D2's docs — not a guess). The fix has to
// live here: detect which top-level modules aren't part of the diagram's main connected
// component and route them into one compact grid band instead of leaving them to be
// scattered as separate islands.
function computeOrphanTopLevelIds(profile, byId) {
  const topLevel = profile.modules.filter((m) => !m.parent);
  if (topLevel.length <= 2) return new Set(); // too few top-level nodes for "island scatter" to occur

  const parent = new Map(topLevel.map((m) => [m.id, m.id]));
  function find(x) {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)));
      x = parent.get(x);
    }
    return x;
  }
  function union(a, b) {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  }

  for (const r of profile.relationships ?? []) {
    const a = topLevelAncestorId(byId, r.from);
    const b = topLevelAncestorId(byId, r.to);
    if (parent.has(a) && parent.has(b) && a !== b) union(a, b);
  }

  const groups = new Map(); // root id -> member ids
  for (const m of topLevel) {
    const root = find(m.id);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(m.id);
  }
  if (groups.size <= 1) return new Set(); // already one connected graph — nothing to band

  const sortedGroups = [...groups.values()].sort((a, b) => b.length - a.length);
  const mainGroup = new Set(sortedGroups[0]);
  const orphanIds = topLevel.filter((m) => !mainGroup.has(m.id)).map((m) => m.id);

  // Merging exactly one lonely module into its own "Other modules" box adds a labeled
  // wrapper for no real benefit — banding only pays off once it's actually collapsing
  // 2+ separate islands into one.
  return orphanIds.length >= 2 ? new Set(orphanIds) : new Set();
}

function inferShape(module) {
  if (module.kind !== "infrastructure") return undefined;
  const haystack = `${module.name} ${module.id}`;
  for (const [pattern, shape] of INFRA_KEYWORD_SHAPE) {
    if (pattern.test(haystack)) return shape;
  }
  return undefined;
}

function primarySource(module) {
  const [s] = module.sources;
  if (!s) return undefined;
  return s.line ? `${s.path}:${s.line}` : s.path;
}

/**
 * Narrows a profile to one module and its full descendant subtree — the "business logic
 * diagram" case: same visual language and mapper as the overview, just filtered before
 * generation. Unlike archify's own `--scope` (capped at one level of children, because
 * its grid layout doesn't handle deeper nesting well), this shows the whole subtree —
 * D2's dotted-path containers nest to arbitrary depth without that constraint.
 *
 * A relationship crossing the scope boundary keeps its edge and pulls in the far module
 * as a reference-only node (`archposterExternal: true`, rendered with the muted
 * "external" class) — evidence never silently disappears just because it points outside
 * the requested module.
 *
 * @param {object} profile validated archatlas project-profile.json contents
 * @param {string} moduleId the module to scope to
 * @returns {object} a narrowed profile, suitable for profileToD2
 */
export function scopeProfile(profile, moduleId) {
  const byId = new Map(profile.modules.map((m) => [m.id, m]));
  if (!byId.has(moduleId)) throw new Error(`--scope "${moduleId}" does not match any module id`);

  const included = new Set([moduleId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const m of profile.modules) {
      if (m.parent && included.has(m.parent) && !included.has(m.id)) {
        included.add(m.id);
        changed = true;
      }
    }
  }
  if (included.size === 1) {
    throw new Error(`--scope "${moduleId}" has no descendant modules — nothing to render beyond the module itself`);
  }

  const scopedModules = profile.modules
    .filter((m) => included.has(m.id))
    .map((m) => (m.id === moduleId ? { ...m, parent: undefined } : m));

  const relationships = [];
  const externalIds = new Set();
  for (const r of profile.relationships ?? []) {
    const fromIn = included.has(r.from);
    const toIn = included.has(r.to);
    if (!fromIn && !toIn) continue;
    relationships.push(r);
    if (fromIn && !toIn) externalIds.add(r.to);
    if (toIn && !fromIn) externalIds.add(r.from);
  }

  const externalModules = [...externalIds]
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((m) => ({ ...m, parent: undefined, layer: undefined, archposterExternal: true }));

  return { ...profile, modules: [...scopedModules, ...externalModules], relationships };
}

/**
 * @param {object} profile validated archatlas project-profile.json contents
 * @param {{ title?: string, direction?: "down"|"right" }} [opts]
 * @returns {string} a .d2 diagram script
 */
export function profileToD2(profile, opts = {}) {
  const byId = new Map(profile.modules.map((m) => [m.id, m]));

  for (const m of profile.modules) {
    if (D2_RESERVED.has(m.id)) {
      throw new Error(`module id "${m.id}" collides with a D2 reserved word — rename it in the profile`);
    }
  }

  const orphanTopLevelIds = computeOrphanTopLevelIds(profile, byId);
  const qp = (id) => qualifiedPath(byId, id, orphanTopLevelIds);

  const lines = [];
  const title = opts.title ?? `${profile.project.name} — Architecture`;
  // "right" beat "down" head-to-head on a real 15-module profile: a long dependency
  // chain (App -> Router/Features -> children -> shared infra) stacked in one tall,
  // sparse column under "down" (6024px tall) vs a compact, balanced landscape layout
  // under "right" (3818px tall for the same content) — kept as the default rather than
  // re-litigated per diagram.
  const direction = opts.direction ?? "right";

  lines.push(
    "# Generated by archposter from archatlas's project-profile.json — mechanical, evidence-sourced.",
    "# Do not hand-edit; regenerate from the profile instead.",
    "",
    `direction: ${direction}`,
    "",
    "title: {",
    `  label: ${q(title)}`,
    "  near: top-center",
    "  shape: text",
    "  style.font-size: 28",
    "  style.bold: true",
    "}",
    "",
    ""
  );

  if (orphanTopLevelIds.size) {
    // Plain nested container, not grid-rows/grid-columns: grid cells only get straight
    // center-to-center connections with no path-finding, which overlapped labels badly
    // the first time this ran against a real orphan cluster that had genuine internal
    // relationships (not just isolated singletons). A plain container gets the same
    // proper auto-routed layout the profile's own `parent` nesting already produces
    // cleanly elsewhere in this diagram — reuse that instead of a second mechanism.
    lines.push(
      `${ORPHAN_CONTAINER_ID}: ${q(ORPHAN_CONTAINER_LABEL)}`,
      `${ORPHAN_CONTAINER_ID}.style.fill: "transparent"`,
      `${ORPHAN_CONTAINER_ID}.style.stroke: "#94a3b8"`,
      `${ORPHAN_CONTAINER_ID}.style.stroke-dash: 3`,
      ""
    );
  }

  // Emit every container ancestor exactly once (a module with children needs its own
  // line before its children can nest under it, even though every module already gets
  // its own line below) — otherwise a parent with no other properties never gets a label
  // of its own and D2 falls back to showing its bare id. Styled the same direct way as
  // any other module, using its own `kind` — a container is still a real module.
  const emittedContainers = new Set();
  for (const m of profile.modules) {
    if (!m.parent) continue;
    const parent = byId.get(m.parent);
    if (!parent) throw new Error(`module "${m.id}" has parent "${m.parent}", which does not match any module id`);
    const parentPath = qp(parent.id);
    if (emittedContainers.has(parentPath)) continue;
    emittedContainers.add(parentPath);
    lines.push(`${parentPath}: ${q(parent.name)}`, ...styleLines(parentPath, KIND_STYLE[parent.kind] ?? KIND_STYLE.business));
  }

  for (const m of profile.modules) {
    const path = qp(m.id);
    lines.push(`${path}: ${q(m.name)}`);
    lines.push(...styleLines(path, m.archposterExternal ? KIND_STYLE.external : KIND_STYLE[m.kind] ?? KIND_STYLE.business));
    const shape = inferShape(m);
    if (shape) lines.push(`${path}.shape: ${shape}`);
    if (m.layer) lines.push(`${path}.style.font-size: 14`);
    const source = primarySource(m);
    if (source) lines.push(`${path}.tooltip: ${q(source)}`);
    lines.push("");
  }

  for (const r of profile.relationships ?? []) {
    const from = byId.get(r.from);
    const to = byId.get(r.to);
    if (!from) throw new Error(`relationship references unknown module "${r.from}"`);
    if (!to) throw new Error(`relationship references unknown module "${r.to}"`);
    const fromPath = qp(from.id);
    const toPath = qp(to.id);
    const label = r.label ?? r.kind.replace(/_/g, " ");
    if (ASYNC_RELATIONSHIP_KINDS.has(r.kind)) {
      // Inline block scopes the style to exactly this connection — an indexed reference
      // like `(a -> b)[0]` would instead target the *first-ever* edge between that pair,
      // silently styling the wrong one whenever two relationships share one from/to.
      lines.push(`${fromPath} -> ${toPath}: ${q(label)} {`, "  style.stroke-dash: 4", "}");
    } else {
      lines.push(`${fromPath} -> ${toPath}: ${q(label)}`);
    }
  }

  if (profile.project.platforms?.length) {
    lines.push("", "platforms: {", "  near: top-right", "  shape: text", "  style.font-size: 12", "  label: |md");
    for (const p of profile.project.platforms) {
      const stack = p.tech_stack?.length ? p.tech_stack.join(", ") : "(tech stack not recorded)";
      lines.push(`    - **${p.kind}**: ${stack}`);
    }
    lines.push("  |", "}");
  }

  return lines.join("\n") + "\n";
}
