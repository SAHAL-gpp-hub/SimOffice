# SimOffice (Cyber Training Simulation)

Specification-first multi-user cyber drill workspace pairing Babylon.js 7 + Colyseus with NestJS, Kysely/PostgreSQL, Redis, and a `dockerode` sandbox orchestrator.

**Status:** `SPEC-FIRST` (runtime drills unverified) · **Licence:** All rights reserved

## Overview
SimOffice specifies a collaborative 3D cyber training platform alongside a 14-document architecture and pilot specification suite (indexed in [`docs/README.md`](https://github.com/SAHAL-gpp-hub/SimOffice/blob/de47966b/docs/README.md)). The client workspace declares `@babylonjs/core ^7.54.3` and `colyseus.js ^0.15.28` with React and Zustand, while backend services target NestJS (`TeamRoom`, `GVisorProvider`), Kysely/PostgreSQL, Redis, and `dockerode`. Runtime execution, container isolation, and end-to-end drills have not yet been verified.

## Key Capabilities
- **Client Dependencies (Verified in Code):** [`client/package.json`](https://github.com/SAHAL-gpp-hub/SimOffice/blob/de47966b/client/package.json) declares `@babylonjs/core ^7.54.3` + `colyseus.js ^0.15.28` + React + Zustand.
- **Server & Sandbox Modules (Specified):** [`TeamRoom.ts`](https://github.com/SAHAL-gpp-hub/SimOffice/blob/de47966b/server/src/rooms/TeamRoom.ts) and [`gvisor.provider.ts`](https://github.com/SAHAL-gpp-hub/SimOffice/blob/de47966b/server/src/sandbox/gvisor.provider.ts) sit alongside the 14-document suite in [`docs/README.md`](https://github.com/SAHAL-gpp-hub/SimOffice/blob/de47966b/docs/README.md).
- **Static Test Inventory:** `80` static test/spec definitions across `18` files (`69` unit/client + `11` `.e2e-spec.ts`).

## Architecture (Specified)
```mermaid
flowchart LR
  C["Babylon.js 7 + Colyseus Client (Specified)"] --> S["NestJS + TeamRoom + Redis/PG (Specified)"]
  S --> O["dockerode + GVisor Orchestrator (Specified)"]
```

## Stack
- **Client:** Babylon.js 7 (`@babylonjs/core ^7.54.3`), `colyseus.js ^0.15.28`, React, Zustand, TypeScript
- **Server & Orchestrator:** NestJS, Colyseus, Kysely, PostgreSQL, Redis, `dockerode`

## Visuals & Demo
- Architecture-diagram-only (`SPEC-FIRST`); no live runtime footage is published.

## Run It
> Clean-machine runtime execution is unverified (`0` CI workflows; committed `server/test_output.txt` records `3 failed, 8 passed` suites). Setup commands will be published after DI test failures and configuration checks pass.

## Project Structure
- `client/` — Babylon.js 7 + React + Colyseus frontend
- `server/` — NestJS API, Colyseus `TeamRoom`, tests (`test_output.txt`)
- `sandbox-orchestrator/` — `dockerode` container management service
- `docs/` — 14-document architecture specification (`docs/README.md`)

## Status and Known Limitations
- Committed `server/test_output.txt` records `3 failed` suites (`8 failed` tests on `ThrottlerGuard` / `SANDBOX_PROVIDER` DI).
- [`TeamRoom.ts#L62`](https://github.com/SAHAL-gpp-hub/SimOffice/blob/de47966b/server/src/rooms/TeamRoom.ts#L62) currently accepts client movement without server validation; `gvisor.provider.spec.ts` uses mocked `fetch`.

## Licence
All rights reserved.

Last verified: 2026-12-11
