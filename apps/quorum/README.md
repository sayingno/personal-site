# Quorum

**Enterprise-grade distributed state management for a single boolean.**

Quorum is a desktop application with exactly one feature: a switch. Before
you're even allowed to touch it, you must scroll through and accept its
Terms of Service. Turning it on or off then requires, in order:

1. **Change Advisory Board review** — every proposed toggle is filed as a
   change request and must be reviewed and approved by a CAB bot, which may
   (with some probability) request more information and force a
   resubmission before approving it.
2. **Raft consensus** — a 5-node cluster, each node a real OS worker thread,
   runs genuine leader election (randomized timeouts, terms, `RequestVote`
   RPCs) and log replication (`AppendEntries`, majority commit) to agree
   that the toggle should happen. The "network" between nodes is simulated
   with randomized latency and a small chance of dropped packets, because a
   consensus system that never loses a packet isn't a serious one.
3. **Compilation** — the toggle is compiled from source (`TOGGLE(false);`)
   through a real lexer, recursive-descent parser, AST, constant-folding
   optimizer, and bytecode codegen. The optimizer resolves the entire
   computation at compile time, so the target VM only needs to implement
   one instruction: `PRINT`.
4. **Byzantine committee ratification** — 5 independent agents (tolerating
   1 faulty member) vote on whether to ratify the already-computed result.
   At least `2f+1` YES votes are required.
5. **Ledger commit** — the change is appended to a SHA-256 hash-chained,
   tamper-evident, disk-persisted ledger. The entire history of your switch
   is permanently auditable and independently verifiable at any time.
6. **Multi-region replication** — the committed block is propagated to
   three simulated regions (`us-east-1`, `eu-west-1`, `ap-southeast-2`)
   before the state is considered globally consistent. Regions occasionally
   lag and have to retry.

After a successful toggle, the switch enters a mandatory 8-second cooldown
"to prevent state-oscillation incidents." Every toggle's real wall-clock
duration is recorded, a modeled compute cost (fractions of a cent, priced
per consensus message / bytecode instruction / vote / ledger byte / region
replication-millisecond) is billed to a running total, and any anomaly
along the way — a resubmitted change request, a dissenting committee vote,
a lagging region — is written to a persisted incident log with a severity
level. All of this is visible on a Status tab with real p50/p99 latency
numbers computed from actual toggle history.

No part of this is faked. The Raft election really elects a leader. The
compiler really tokenizes, parses, optimizes, and generates bytecode. The
committee really tallies votes with a real quorum threshold. The ledger
really is a hash chain — flip one bit in any historical block and
`verify()` will catch it. The latency percentiles are computed from real
timings. Only the unit prices in the cost model and the CAB bots' opinions
are invented. It is, genuinely, complicated. It is also, genuinely, a
light switch.

## Running it

```sh
npm install
npm start
```

## Building an installable package

```sh
npm run dist
```

Produces a `.AppImage`/`.deb` (Linux), `.dmg` (macOS), or `.exe` (Windows)
installer via `electron-builder`, depending on platform.

## Architecture

```
apps/quorum/
  main.js              Electron main process: wires the four subsystems
                        together and exposes them to the renderer over IPC.
  preload.js            Context-isolated bridge exposing window.quorum.
  src/
    raftNode.js          One Raft node's state machine (runs in a worker thread).
    raftCluster.js        Spawns the cluster, relays inter-node RPCs, exposes
                          proposeCommand().
    compiler.js           Lexer -> parser -> AST -> optimizer -> codegen.
    vm.js                 The one-instruction (PRINT) virtual machine.
    committee.js           BFT ratification vote.
    changeBoard.js          Change Advisory Board review, ahead of consensus.
    regions.js               Multi-region replication, after ledger commit.
    ledger.js              Hash-chained, persisted, verifiable audit log.
    statsStore.js            Cost model, latency history, incident log.
    settingsStore.js          Terms-of-Service acceptance flag.
    pipeline.js             Orchestrates one toggle through all six stages.
  renderer/               Dashboard UI: cluster view, compiler IR inspector,
                          committee + change-board tab, regions tab, status/
                          SLA tab, ledger explorer, ToS gate, live audit log.
```

## Why

Because a button that just turns a light on is boring, but a button that
turns a light on by holding a leader election first is *interesting*, and
this project's stated design goal was to be as complicated and as useless
as possible, simultaneously and without compromise on either.
