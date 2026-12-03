# Complexity Assessment Matrix

Detailed signal evaluation for gos-router Step 2.

## Objective

Pick the minimum ceremony level that keeps quality risk acceptable — the
cheapest flow that still records what the change risks. The raw score
settles most cases; the risk floor and the size ceiling override it when
they disagree.

## Signal Weights

| Signal | Weight | Rationale |
|:---|:---|:---|
| Files affected | High (×3) | More files = more integration risk |
| Design decisions | High (×3) | Undecided design = THINK investment needed |
| Feature type | Medium (×2) | New features need more exploration than fixes |
| Estimated time | Medium (×2) | Time correlates with complexity |
| Scope | High (×3) | Multi-module = architectural decisions |

## Scoring

Score each signal 0-2 (Low/Medium/High), multiply by weight, sum:

| Total Score | Recommended Level |
|:---|:---|
| 0-4 | Lv0 (direct execution) |
| 5-8 | Lv1 (BUILD → VERIFY) |
| 9-14 | Lv2 (THINK → BUILD → VERIFY) |
| 15+ | Lv3 (THINK → PLAN → BUILD → REVIEW → SHIP) |

Lv4 is not a score band — it is a kind of work: multi-phase delivery that
needs a project container (`gos-project` with a roadmap and phases),
chosen by work shape, never by raw score.

## RISK FLOOR

A risk floor overrides the raw score upward, to at least Lv3:

- High design decisions count as undecided design points — THINK
  investment is owed regardless of how small the diff is.
- A shared surface bounded by cross-module consumption — a file other
  modules import, or a contract several consumers depend on.

## SIZE CEILING

A size ceiling overrides the raw score downward: a score built only from
files/time/scope with Low design decisions and a fix type → at most Lv2.

## Gray areas

- A task with a single gray area sits at Lv2 — the gray area gets a
  decision card and a D-NN entry.
- A second gray area upgrades to Lv3 — the THINK dialogue routes
  gap-closure when it appears.

## Priority chain

When signals disagree, apply in order:

**USER-EXPLICIT INTENT > RISK FLOOR > SIZE CEILING > raw score**

- **User says "simple"/"just fix"**: cap at Lv1 (USER-EXPLICIT INTENT)
- **User says "thorough"/"careful"**: floor at Lv3 (USER-EXPLICIT INTENT)
- **User has been burned before on similar tasks**: +2 (trust deficit)
- **Time pressure**: -1 (but never below Lv0)

## self-check examples

Three profiles scored end to end:

| Profile | Signals | Route |
|:---|:---|:---|
| Mechanical migration (rename an exported helper across 6 call sites) | files 2×3, decisions 0, fix type 0, time 2×2, scope 0 → score 10 | SIZE CEILING (files/time/scope only, Low decisions, fix type) → at most **Lv2** |
| Small gate change on a shared surface (one new leg in gate.cjs) | files 0, decisions 0, fix type 0, time 0, scope 0 → score 0 | shared surface bounded by cross-module consumption → RISK FLOOR → **Lv3** |
| New feature across modules with undecided design | files 2×3, decisions 2×3, new-feature 2×2, scope 2×3 → score 22 | raw score 15+ → **Lv3** |
