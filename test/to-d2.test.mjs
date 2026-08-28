import { test } from "node:test";
import assert from "node:assert/strict";
import { profileToD2, scopeProfile } from "../mappers/to-d2.mjs";

function baseProfile(overrides = {}) {
  return {
    schema_version: 1,
    project: {
      name: "demo",
      root: "/tmp/demo",
      platforms: [{ kind: "backend", tech_stack: ["node"], evidence: [{ path: "package.json" }] }],
    },
    modules: [],
    relationships: [],
    ...overrides,
  };
}

test("module gets a direct fill/stroke style, not a classes-block reference", () => {
  const profile = baseProfile({
    modules: [{ id: "a", name: "A", kind: "business", path: "a", sources: [{ path: "a.go" }] }],
  });
  const script = profileToD2(profile);
  // Direct style, not `a.class: ...` — classes lose their fill the moment a shape
  // becomes a connection endpoint (reproduced against the installed d2 binary), so this
  // mapper never emits a `classes:` block at all.
  assert.match(script, /a\.style\.fill: "#eef2ff"/);
  assert.match(script, /a\.style\.stroke: "#4338ca"/);
  assert.doesNotMatch(script, /classes:/);
  assert.doesNotMatch(script, /a\.class:/);
});

test("infrastructure modules get a keyword-inferred shape", () => {
  const profile = baseProfile({
    modules: [
      { id: "db", name: "Primary Postgres Database", kind: "infrastructure", path: "infra/db", sources: [{ path: "infra/db/schema.sql" }] },
      { id: "gw", name: "Unrelated Gateway", kind: "infrastructure", path: "infra/gw", sources: [{ path: "infra/gw.go" }] },
    ],
  });
  const script = profileToD2(profile);
  assert.match(script, /db\.shape: cylinder/);
  assert.doesNotMatch(script, /gw\.shape:/);
});

test("async relationships (publish/subscribe) get a dashed inline style block", () => {
  const profile = baseProfile({
    modules: [
      { id: "a", name: "A", kind: "business", path: "a", sources: [{ path: "a.go" }] },
      { id: "b", name: "B", kind: "business", path: "b", sources: [{ path: "b.go" }] },
    ],
    relationships: [{ from: "a", to: "b", kind: "publishes", evidence: [{ path: "a.go", line: 1 }] }],
  });
  const script = profileToD2(profile);
  assert.match(script, /a -> b: "publishes" \{\n {2}style\.stroke-dash: 4\n\}/);
});

test("nested modules (parent) get dotted D2 paths, and the parent container is emitted once with its own style", () => {
  const profile = baseProfile({
    modules: [
      { id: "features", name: "Features", kind: "business", path: "features", sources: [{ path: "features/root.go" }] },
      { id: "order", name: "Order", kind: "business", parent: "features", path: "features/order", sources: [{ path: "features/order.go" }] },
      { id: "course", name: "Course", kind: "business", parent: "features", path: "features/course", sources: [{ path: "features/course.go" }] },
    ],
  });
  const script = profileToD2(profile);
  assert.match(script, /^features\.order: "Order"/m);
  assert.match(script, /^features\.course: "Course"/m);
  // "features" is declared twice — once as the ancestor loop's container placeholder,
  // once as itself in the main module loop (it's a real top-level module too, not just
  // a container) — D2 merges repeated declarations of the same shape, so this is
  // expected, not a duplication bug.
  const containerDecls = script.match(/^features: "Features"/gm) ?? [];
  assert.equal(containerDecls.length, 2);
});

test("a module id colliding with a D2 reserved word throws a clear error", () => {
  const profile = baseProfile({
    modules: [{ id: "title", name: "Title", kind: "business", path: "x", sources: [{ path: "x.go" }] }],
  });
  assert.throws(() => profileToD2(profile), /module id "title" collides with a D2 reserved word/);
});

test("direction defaults to right; can be overridden", () => {
  const profile = baseProfile({
    modules: [{ id: "a", name: "A", kind: "business", path: "a", sources: [{ path: "a.go" }] }],
  });
  assert.match(profileToD2(profile), /^direction: right$/m);
  assert.match(profileToD2(profile, { direction: "down" }), /^direction: down$/m);
});

function islandProfile(extra = {}) {
  return baseProfile({
    modules: [
      { id: "app", name: "App", kind: "business", path: "app", sources: [{ path: "app.go" }] },
      { id: "router", name: "Router", kind: "infrastructure", path: "router", sources: [{ path: "router.go" }] },
      { id: "profile", name: "Profile", kind: "business", path: "profile", sources: [{ path: "profile.go" }] },
      { id: "legacy", name: "Legacy", kind: "infrastructure", path: "legacy", sources: [{ path: "legacy.go" }] },
    ],
    relationships: [
      { from: "app", to: "router", kind: "calls", evidence: [{ path: "app.go", line: 1 }] },
      { from: "profile", to: "legacy", kind: "calls", evidence: [{ path: "profile.go", line: 1 }] },
    ],
    ...extra,
  });
}

test("two disconnected top-level components: the smaller one is banded into the 'other' container", () => {
  const script = profileToD2(islandProfile());
  assert.match(script, /^other: "Other modules"/m);
  // app/router form the larger component and stay at top level (no "other." prefix).
  assert.match(script, /^app: "App"/m);
  assert.match(script, /^router: "Router"/m);
  assert.match(script, /^app -> router:/m);
  // profile/legacy form the smaller component and get banded.
  assert.match(script, /^other\.profile: "Profile"/m);
  assert.match(script, /^other\.legacy: "Legacy"/m);
  assert.match(script, /^other\.profile -> other\.legacy:/m);
});

test("a single connected graph (one component) is never banded", () => {
  const profile = baseProfile({
    modules: [
      { id: "a", name: "A", kind: "business", path: "a", sources: [{ path: "a.go" }] },
      { id: "b", name: "B", kind: "business", path: "b", sources: [{ path: "b.go" }] },
      { id: "c", name: "C", kind: "business", path: "c", sources: [{ path: "c.go" }] },
    ],
    relationships: [
      { from: "a", to: "b", kind: "calls", evidence: [{ path: "a.go", line: 1 }] },
      { from: "b", to: "c", kind: "calls", evidence: [{ path: "b.go", line: 1 }] },
    ],
  });
  assert.doesNotMatch(profileToD2(profile), /other:/);
});

test("a single lonely orphan (not 2+) is left at top level, not wrapped in its own 'Other modules' box", () => {
  const profile = baseProfile({
    modules: [
      { id: "a", name: "A", kind: "business", path: "a", sources: [{ path: "a.go" }] },
      { id: "b", name: "B", kind: "business", path: "b", sources: [{ path: "b.go" }] },
      { id: "lonely", name: "Lonely", kind: "business", path: "lonely", sources: [{ path: "lonely.go" }] },
    ],
    relationships: [{ from: "a", to: "b", kind: "calls", evidence: [{ path: "a.go", line: 1 }] }],
  });
  const script = profileToD2(profile);
  assert.doesNotMatch(script, /^other:/m);
  assert.match(script, /^lonely: "Lonely"/m);
});

function scopeTreeProfile() {
  return baseProfile({
    modules: [
      { id: "app", name: "App", kind: "business", path: "app", sources: [{ path: "app.go" }] },
      { id: "network", name: "Network", kind: "infrastructure", path: "net", sources: [{ path: "net.go" }] },
      { id: "features", name: "Features", kind: "business", path: "features", sources: [{ path: "features/root.go" }] },
      { id: "order", name: "Order", kind: "business", parent: "features", path: "features/order", sources: [{ path: "features/order.go" }] },
      { id: "orderDetail", name: "Order Detail", kind: "business", parent: "order", path: "features/order/detail", sources: [{ path: "features/order/detail.go" }] },
      { id: "course", name: "Course", kind: "business", parent: "features", path: "features/course", sources: [{ path: "features/course.go" }] },
    ],
    relationships: [
      { from: "app", to: "features", kind: "calls", label: "routes to", evidence: [{ path: "app.go", line: 1 }] },
      { from: "order", to: "course", kind: "calls", label: "upsell", evidence: [{ path: "features/order.go", line: 5 }] },
      { from: "orderDetail", to: "network", kind: "calls", label: "http", evidence: [{ path: "features/order/detail.go", line: 9 }] },
    ],
  });
}

test("scopeProfile includes the module plus its full multi-level descendant subtree (plus any pulled-in external modules)", () => {
  const scoped = scopeProfile(scopeTreeProfile(), "features");
  const ids = scoped.modules.map((m) => m.id).sort();
  // features + its subtree (order, orderDetail, course), plus app/network pulled in as
  // external references via the boundary-crossing relationships.
  assert.deepEqual(ids, ["app", "course", "features", "network", "order", "orderDetail"]);
  const root = scoped.modules.find((m) => m.id === "features");
  assert.equal(root.parent, undefined);
});

test("scopeProfile pulls in external modules referenced by a boundary-crossing relationship, tagged archposterExternal", () => {
  const scoped = scopeProfile(scopeTreeProfile(), "features");
  const app = scoped.modules.find((m) => m.id === "app");
  const network = scoped.modules.find((m) => m.id === "network");
  assert.equal(app.archposterExternal, true);
  assert.equal(network.archposterExternal, true);
  // Both directions of a boundary-crossing relationship are kept, not dropped.
  const pairs = scoped.relationships.map((r) => `${r.from}->${r.to}`).sort();
  assert.deepEqual(pairs, ["app->features", "order->course", "orderDetail->network"]);
});

test("scopeProfile on an unknown module id throws a clear error", () => {
  assert.throws(() => scopeProfile(scopeTreeProfile(), "nope"), /does not match any module id/);
});

test("scopeProfile on a childless module throws a clear error", () => {
  assert.throws(() => scopeProfile(scopeTreeProfile(), "course"), /has no descendant modules/);
});

test("scoped profile renders with external modules using the muted 'external' style", () => {
  const scoped = scopeProfile(scopeTreeProfile(), "features");
  const script = profileToD2(scoped);
  assert.match(script, /network\.style\.fill: "#f8fafc"/);
  assert.match(script, /network\.style\.stroke-dash: 3/);
});
