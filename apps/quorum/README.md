# Quorum

**Enterprise-grade distributed execution management for one share of a
fictional stock.**

Quorum is a desktop application with exactly one tradable instrument:
**QRM**, a fictional, self-referential ticker (the app trades a security
named after itself), and exactly one position size: FLAT or LONG 1 share.
Before you're even allowed to touch the position toggle, you must scroll
through and accept a full Risk Disclosure & Client Agreement. Submitting an
order then requires, in order:

1. **Pre-trade compliance review** — every proposed order is filed as a
   compliance ticket and must be cleared by a compliance officer, who may
   (with some probability) flag it for manual review and force a
   resubmission before clearing it.
2. **OMS consensus** — a 5-node Order Management System cluster, each node
   a real OS worker thread, runs genuine Raft leader election (randomized
   timeouts, terms, `RequestVote` RPCs) and log replication
   (`AppendEntries`, majority commit) to agree the order should be
   accepted. The "network" between nodes is simulated with randomized
   latency and a small chance of dropped packets, because a consensus
   system that never loses a packet isn't a serious one.
3. **Order translation** — the order is compiled from source
   (`TOGGLE(false);`) through a real lexer, recursive-descent parser, AST,
   constant-folding optimizer, and bytecode codegen, targeting a VM whose
   only instruction is `PRINT`, to determine the target side (buy or sell).
4. **Risk committee ratification** — 5 independent risk officers
   (tolerating 1 faulty member) vote, BFT-style, on whether to ratify the
   already-computed fill. At least `2f+1` YES votes are required.
5. **Blotter commit** — the fill is appended to a SHA-256 hash-chained,
   tamper-evident, disk-persisted trade blotter. The entire trade history
   is permanently auditable and independently verifiable at any time.
6. **Smart order routing** — the committed fill is routed to three
   simulated execution venues (`NASDAQ`, `NYSE-ARCA`, `IEX`) before being
   considered settled. Venues occasionally lag and have to retry.

A live (fake) market data feed drives a random-walk price for QRM, purely
decorative — nothing in the order pipeline reads it to decide whether an
order is accepted, priced, or routed. It exists only so the P&L math has
something to work with: entry and exit prices are captured at each fill,
and realized/unrealized P&L are computed for real from them. Every order
generates genuine FIX 4.2 tag=value messages (`NewOrderSingle` out,
`ExecutionReport` in), visible on a FIX Log tab. After a filled order, the
position enters a mandatory 8-second wash-trade cooldown. Every order's
real wall-clock duration is recorded, a modeled commission/fee (fractions
of a cent, priced per consensus message / bytecode instruction / vote /
blotter byte / venue routing-millisecond) is billed to a running total, and
any anomaly along the way — a resubmitted compliance ticket, a dissenting
risk vote, a lagging venue — is written to a persisted trade-exception log
with a severity level. All of this is visible on a Desk Stats tab with real
p50/p99 latency numbers computed from actual order history.

No part of the machinery is faked. The Raft election really elects a
leader. The compiler really tokenizes, parses, optimizes, and generates
bytecode. The risk committee really tallies votes with a real quorum
threshold. The blotter really is a hash chain — flip one bit in any
historical block and `verify()` will catch it. The FIX messages use real
tag semantics. The P&L is computed for real from the fake price. The
latency percentiles are computed from real timings. Only QRM's price, the
unit prices in the fee model, and the compliance officers' opinions are
invented. **This is a local, offline simulator: it has no connection to any
real exchange, broker, clearinghouse, or market data provider, places no
real orders, moves no real money, and is not investment advice.** It is,
genuinely, complicated. It is also, genuinely, a light switch wearing a
suit.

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
  main.js              Electron main process: wires every subsystem
                        together and exposes them to the renderer over IPC.
  preload.js            Context-isolated bridge exposing window.quorum.
  src/
    raftNode.js          One OMS node's Raft state machine (worker thread).
    raftCluster.js        Spawns the cluster, relays inter-node RPCs, exposes
                          proposeCommand().
    compiler.js           Lexer -> parser -> AST -> optimizer -> codegen.
    vm.js                 The one-instruction (PRINT) virtual machine.
    committee.js           Risk committee BFT ratification vote.
    changeBoard.js          Pre-trade compliance review, ahead of consensus.
    regions.js               Smart order routing across venues, after the
                          blotter commit.
    marketData.js            Fake random-walk price feed for QRM.
    positionBook.js           Position + realized/unrealized P&L tracking.
    fixMessages.js             FIX 4.2 NewOrderSingle / ExecutionReport
                          message formatting.
    ledger.js              Hash-chained, persisted, verifiable trade blotter.
    statsStore.js            Fee model, latency history, trade-exception log.
    settingsStore.js          Risk Disclosure acceptance flag.
    pipeline.js             Orchestrates one order through all six stages.
  renderer/               Dashboard UI: OMS cluster view, order-translation
                          IR inspector, risk-committee + compliance tab,
                          venues tab, FIX log tab, desk-stats tab, blotter
                          explorer, ticker, P&L readout, risk-disclosure
                          gate, live audit log.
```

## Why

Because a button that just turns a light on is boring, but a button that
turns a light on by holding a leader election, clearing compliance, and
routing to three exchanges first is *interesting*, and this project's
stated design goal was to be as complicated and as useless as possible,
simultaneously and without compromise on either.
