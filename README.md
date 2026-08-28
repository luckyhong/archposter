<h1 align="center">ArchPoster</h1>

<p align="center">
  Render <a href="https://github.com/luckyhong/archatlas">archatlas</a>'s evidence-grounded
  <code>project-profile.json</code> into one polished, detailed, <em>static</em> architecture
  diagram — a different, independent visual identity from
  <a href="https://github.com/tt-a1i/archify">archify</a>, with no archify dependency at all.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <img alt="Node" src="https://img.shields.io/badge/node-%3E%3D18-339933?logo=node.js&logoColor=white">
  <img alt="Status" src="https://img.shields.io/badge/status-v0.1%20early-orange">
  <a href="README_ZH.md"><img alt="中文说明" src="https://img.shields.io/badge/docs-中文说明-informational"></a>
</p>

## Why this exists alongside archify

[archify](https://github.com/tt-a1i/archify) renders a polished, *interactive* HTML
diagram (pan/zoom, search, theme switching) from a typed JSON spec. ArchPoster answers a
different, narrower question: **"just give me one static, detailed, elegant picture" —
no browser interactivity, no archify schema, no archify dependency at all.** Same
evidence-grounded input (archatlas's `project-profile.json`), a completely independent
rendering path, built on [D2](https://d2lang.com) instead.

Both are legitimate answers to "generate an architecture diagram" — pick whichever output
shape you actually need. Neither replaces the other.

## How it works

```
project-profile.json ──▶ mappers/to-d2.mjs ──▶ .d2 script ──▶ d2 CLI ──▶ static SVG/PNG/PDF
```

archatlas owns reading the repository and producing a sourced, checkable profile.
ArchPoster only translates that profile into D2's diagram language and renders it — it
never re-analyzes the code itself.

## What it does

1. **Renders the whole project as one diagram**, or **`--scope <moduleId>`** for just one
   module and its full descendant subtree (deeper than archify's one-level cap — D2's
   nested containers don't share that constraint). A relationship crossing the scope
   boundary pulls in the far module as a muted "external reference" node instead of
   silently dropping it.
2. **Groups disconnected modules instead of scattering them.** D2's free layout engines
   (dagre/elk) spread unrelated subgraphs across large empty gaps with no way to tune
   that spacing — confirmed against the installed engine's own CLI help, not assumed.
   ArchPoster detects the diagram's disconnected components itself and bands every
   non-primary one into a compact "Other modules" container instead.
3. **Colors and shapes carry real meaning**: business / infrastructure / shared modules
   get distinct fill colors (applied as direct per-shape styles — D2's `classes`
   mechanism was found to lose its fill the moment a shape becomes a connection
   endpoint, reproduced down to a two-shape minimal case); infrastructure modules get a
   keyword-inferred shape (database → cylinder, queue → queue, auth → hexagon, cloud →
   cloud).
4. **Citations become footnotes, not just tooltips** — a module's primary source
   (`path:line`) is visible directly on the static image, not hidden behind hover/click.

## Install

```bash
brew install d2   # https://d2lang.com/tour/install
npx skills add luckyhong/archatlas -g   # produces the project-profile.json this reads
```

## Quick start

```bash
node bin/archposter.mjs doctor
node bin/archposter.mjs render profile.json --out architecture.png
node bin/archposter.mjs render profile.json --out orders-module.png --scope orders
```

## Examples

[`examples/`](examples/) holds real, reproducible output — not illustrations:

| File | What it shows |
|---|---|
| [`archatlas-self.png`](examples/archatlas-self.png) | archatlas analyzing its own repository (4 modules) |
| [`sample-ios-app.png`](examples/sample-ios-app.png) | An anonymized mirror of a real 15-module production iOS app, with real nested modules and a disconnected module cluster |
| [`sample-ios-app-features-detail.png`](examples/sample-ios-app-features-detail.png) | `--scope features` on the same profile — the module-detail view |
| [`sequence-spike-login.d2`](examples/sequence-spike-login.d2) / [`sequence-spike-async-job.d2`](examples/sequence-spike-async-job.d2) | Hand-authored (not generated) sequence diagrams, spiking D2's native `sequence_diagram` shape — confirmed good enough to build on |

## Status

Early (`v0.1`). The core render path, disconnected-component grouping, `--scope`
module-detail diagrams, and D2's native sequence-diagram rendering (spiked, not yet wired
to real profile data) are implemented and verified against two real profiles. Generating
sequence diagrams from actual code — not just hand-authored samples — needs a
`scenarios[]` concept added to archatlas's profile schema first; that's separate,
larger work, tracked but not started here.

## License

MIT
