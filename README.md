# dsh-enhanced-subagent

Reusable **roles** for DeepSeek Harness subagents: the main agent creates a role once, keeps assigning work to the same child, and decides when that child's context gets compacted.

> **Status: first implementation.** The five tools, the prompt contributions, and the guard are implemented and unit-tested; real-host behaviour (notices in a live snapshot, guard denial, compaction) is verified on a real profile, not in unit tests.

English · [简体中文](README.zh.md)

## Why

Official delegation is one child per call: `subagent` always starts a fresh agent, reuse means remembering a UUID, the parent forgets those UUIDs when its own history is compacted, and a child compacts itself at its own step boundary (80% of the window by default) — often mid-task, where the parent cannot intervene.

This plugin makes reuse the default unit of work:

| Without it | With it |
|---|---|
| A new child per assignment | One child per role, reused across assignments |
| Find the previous child by UUID | Address it by role name (`code-reviewer`) |
| No idea how much context the child has left | Every result reports the child's next-request context estimate; thresholds warn early |
| The child compacts itself, possibly mid-task | The parent owns the budget and compacts between task batches |

## Install

```sh
dsh plugin --profile <profile> add /absolute/path/to/lib/dsh-enhanced-subagent
```

Restart that profile afterwards. The plugin only adds tool names; it never takes over the official `subagent` tool, so it coexists with existing delegation tools.

## Tools

| Tool | What it does |
|---|---|
| `role_create` | Create or update a role: id, purpose, persona, optional model route / preset / budget |
| `role_list` | List roles with slot state and budget; pass `role` for one role's full measurement |
| `role_dispatch` | Assign work: starts the child on first use, continues the same conversation afterwards; `compact: true` condenses its history first |
| `role_delete` | Remove a role (keeps the child session; does not stop a running child by default) |
| `subagent_once` | A one-shot child for work that does not deserve a role |

Typical flow:

1. The parent notices a recurring task → `role_create({ id: "code-reviewer", description: "…", persona: "…" })`.
2. `role_dispatch({ role: "code-reviewer", task: "…" })`.
3. The completion notice reports the child's next-request context estimate after that result, so a compaction shows up immediately.
4. Near the budget, the notice asks the parent to compact between assignments, by passing `compact: true` on the next one.
5. Past the budget, `role_dispatch` refuses unless it compacts first or `force` is passed.

## Behaviour

- **Session-scoped.** A role belongs to the session that created it; new sessions do not inherit it (no import/export in v1).
- **Budget below the engine threshold.** The default budget is 50% of the window; `compaction-basic` auto-compacts at 80%, so the parent has room to act first.
- **Role card on every assignment.** The child is told which role it is each time, so its own compaction cannot erase its identity.
- **No official-tool takeover.** While a session has roles, the official `subagent` tool is refused with a pointer to `role_dispatch` / `subagent_once` (configurable to `allow`); `subagent_fork` is untouched.

## Configuration

```yaml
- id: enhanced-subagent
  config:
    provider: spawn          # backend that starts a role's child
    budgetRatio: 0.5         # share of the model window used as the budget
    budgetTokens: 300000     # or an absolute budget that wins over the ratio
    watchRatio: 0.75         # watch band, relative to the budget
    approachRatio: 0.9       # approaching band, relative to the budget
    officialSubagent: guide  # guide | allow
    maxRoles: 32
    wakeTimeoutMs: 120000
```

## Known limitations

- Roles are not shared across sessions.
- A cold child has no resident Agent. `role_dispatch({ compact: true })` wakes it, compacts at the idle edge of that wake turn, and only then sends the task — on hosts that release a child between turns, that edge is the only moment a live agent exists. It costs one summary request plus one acknowledgement turn, and a lost race against the host's own settlement reports `not-resident` instead of waiting; the task is not sent.
- Resident roles consume `maxActiveSubagents` slots (8 by default).
- v1 supports persona and budget only — no per-role tool sets or skills.

## Requirements

- `@deepseek-ai/dsh-session` at or above `0.2.2-rc.1`: roles and bindings are session plugin records, and the plugin refuses to load on a host that cannot store them (the error names the host version).
- A compaction backend for `compact: true`: web and desktop compositions mount it per agent preset under `isolate: { compaction: true }`, so it is read through `agentPresets.serviceFor(agent, 'compaction')`; compositions without presets (headless) keep it on `ctx.compaction`. Every other tool works without one, and `compact: true` reports the missing service instead of degrading silently.
- `ctx.tokenMeter` and `ctx.sessionQuery` are optional: without them the plugin reports state without numbers (`unknown`), never a guess.

## Development

See [`AGENTS.md`](AGENTS.md) (standing rules), [`docs/DESIGN.zh.md`](docs/DESIGN.zh.md) (design, Chinese), and [`.agents/notes/`](.agents/notes/README.md) (decision records).
