# Quorum

**Enterprise-grade distributed state management for a single boolean.**

Quorum is a desktop application with exactly one feature: a switch. Turning
it on or off requires, in order:

1. **Raft consensus** — a 5-node cluster, each node a real OS worker thread,
   runs genuine leader election (randomized timeouts, terms, `RequestVote`
   RPCs) and log replication (`AppendEntries`, majority commit) to agree
   that the toggle should happen. The "network" between nodes is simulated
   with randomized latency and a small chance of dropped packets, because a
   consensus system that never loses a packet isn't a serious one.
2. **Compilation** — the toggle is compiled from source (`TOGGLE(false);`)
   through a real lexer, recursive-descent parser, AST, constant-folding
   optimizer, and bytecode codegen. The optimizer resolves the entire
   computation at compile time, so the target VM only needs to implement
   one instruction: `PRINT`.
3. **Byzantine committee ratification** — 5 independent agents (tolerating
   1 faulty member) vote on whether to ratify the already-computed result.
   At least `2f+1` YES votes are required.
4. **Ledger commit** — only once all three subsystems agree is the change
   appended to a SHA-256 hash-chained, tamper-evident, disk-persisted
   ledger. The entire history of your switch is permanently auditable and
   independently verifiable at any time.

No part of this is faked. The Raft election really elects a leader. The
compiler really tokenizes, parses, optimizes, and generates bytecode. The
committee really tallies votes with a real quorum threshold. The ledger
really is a hash chain — flip one bit in any historical block and
`verify()` will catch it. It is, genuinely, complicated. It is also,
genuinely, a light switch.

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
    ledger.js              Hash-chained, persisted, verifiable audit log.
    pipeline.js             Orchestrates one toggle through all four stages.
  renderer/               Dashboard UI: cluster view, compiler IR inspector,
                          committee vote tally, ledger explorer, live audit log.
```

## Why

Because a button that just turns a light on is boring, but a button that
turns a light on by holding a leader election first is *interesting*, and
this project's stated design goal was to be as complicated and as useless
as possible, simultaneously and without compromise on either.
