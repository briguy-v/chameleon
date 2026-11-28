# QA status

## Passed in the preparation environment

- 7 game-engine tests: roles, scoring, ties (including after an elimination), multiple and zero Chameleons, skipped votes, eliminated players, and restart.
- 2 Google Apps Script tests: receipt authentication, duplicate request handling, migration.
- 2 shared P2P session tests: lost messages, concurrent votes, three-player majority failover, original host rejoining, and two-player pause/resumption.
- 3 integrated two-client game flow tests: real adapter code and game engine, using simulated browser/Google/network library APIs. Every mode goes through 13 ordered flow checks (Google has a 14th for custom URL routing).
- 2 adapter wire tests: discovery, bidirectional delivery, large Unicode snapshot delivery, disconnect/rejoin, and resumed message delivery, with external APIs simulated.
- Strict TypeScript check of Google adapter and shared P2P session; syntax check of TS/TSX source files and both browser test scripts.

See `QA-TEST-RESULTS.txt` for the final test output.

## Not verified

- Full Vite/React production build and complete third-party TypeScript declarations.
- Rendered desktop/mobile UI, QR scanning, popups, and live two-browser gameplay in all three modes.
- Live Google Apps Script deployment, public PeerJS and Trystero relays, actual WebRTC/ICE/TURN, different devices/networks.

The npm registry DNS lookup failed and the installed browser policy blocks navigation. No real deployments were changed. The browser test suite is included but not marked as passed. Run `npm run build`, `npm run test:browser`, and `npm run test:multiplayer` locally (see README). Two clients cannot elect a new host while one is offline; a three-client test is required for automatic host replacement. The included three-client test is a simulation, not a live browser run.

## Changes

- Fixed nullable validated Google URL in strict TypeScript.
- Mark kicked Google players as removed and clear their stale game view; stop P2P rejoin on removal.
- Authoritative host controls, rather than original creator fallback.
- Use round options from the authoritative game state for both word selection screens.
- Catch startup failures and suppress stale callbacks after leaving a room.
- Ignore unsolicited heartbeats/terms from nonmembers of an established P2P room.
- Clean up PeerJS startup/reconnect timers and stale events, and handle Trystero leave errors.
- Integrated protocol/adapter tests and corrected browser test assumptions after reconnect.

- Removed the native WebRTC adapter, signaling server, settings, direct ws dependency and associated tests. PeerJS and Trystero still use WebRTC internally.
