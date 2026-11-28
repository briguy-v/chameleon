# Chameleon — standalone GitHub Pages game

A mobile-friendly multiplayer game with a shared rules engine, QR invitations, contextual help and three connection options. The static React frontend can run on GitHub Pages; it does not require the original portfolio application.

## Run locally

Install Node.js 22 or later (Node 22 LTS matches the GitHub Actions workflow). From this repository's root:

```sh
npm install
npm run dev
```

Open `http://localhost:5180`. To create a production bundle, run `npm run build`; `npm run preview` serves it locally. All paths are relative so both a GitHub project site and a root site work.

## Deploy to GitHub Pages

1. Create an empty GitHub repository, e.g. `chameleon` (public if you use GitHub Free).
2. Ensure the project files, including `.github/workflows/pages.yml`, are at the repository root. Before committing, confirm that `.env`, OAuth credentials and local deployment configuration are ignored by Git (see below).
3. From that directory run:

```sh
git init
git add .
git commit -m "Initial Chameleon game"
git branch -M main
git remote add origin https://github.com/YOUR_GITHUB_USERNAME/chameleon.git
git push -u origin main
```

If you use a different repository name or account, change the remote URL. In the repository go to **Settings → Pages → Build and deployment → Source → GitHub Actions**. If the initial workflow started before Pages was enabled, go to **Actions → Deploy Chameleon to GitHub Pages → Run workflow**. The included workflow installs dependencies, runs the tests, builds `dist`, and deploys it. Replace `YOUR_GITHUB_USERNAME` with the web development account that owns the repository. The deployed URL is `https://YOUR_GITHUB_USERNAME.github.io/chameleon/`. The portfolio footer remains unchanged.

**Update the Google backend before testing the default connection** (instructions below). The default endpoint is the original deployment URL, not a newly deployed server.

## Using the game

- Enter your name and create a game, or enter a room code to join. Google Apps Script is the default for a fresh session. The connection selector also offers PeerJS and Trystero.
- **Settings** on the opening screen accepts a custom Google Apps Script `/exec` URL. **Use default Google script** resets the endpoint. The app only accepts HTTPS Google deployment URLs, asks you to confirm custom deployments, and includes a custom endpoint in the room invitation. Only use scripts you trust: JSONP executes the deployment's returned JavaScript in the page. The invite does not contain credentials.
- Every screen has a **?** button for brief instructions. **Share / QR** opens an invite overlay for any player. The host's lobby has **Game settings** with **Game** and **Points** tabs. Changes are saved together with **Save settings**; Cancel discards the draft. Guests can view points but cannot edit them.
- Ties eliminate nobody and award no ballot points. The existing 20-ballot safety cap is retained.

## Selecting a transport

At the join screen, choose one of the three adapters, enter a name, then create or join a room. **Share / QR** is accessible from every game phase for every player; it encodes the page URL, room code and adapter, plus the custom Google deployment URL if used. No identity tokens, roles or secret words are in the QR. The link opens the join form with the correct room/adapter prefilled. A page refresh restores the current session from sessionStorage; **Exit room** returns to the selector. On the same browser profile the saved player ID/token and P2P backup survive a normal reload. All players must use the same mode and page origin. Changing adapter creates or joins a separate room, not a migration of a live game. Old native WebRTC room invitations are no longer supported; create a fresh room in one of the three available modes.

| Adapter | Game authority | Discovery |
| --- | --- | --- |
| Google Apps Script | Deployed Apps Script | Existing HTTP endpoint |
| PeerJS | Host browser | Default public PeerJS signaling service |
| Trystero | Host browser | Default public Nostr relays |

P2P rooms use a random 12-character room code and up to 12 players. Google mode retains the original 4-character create code. The public signaling services are not guaranteed available. Actual P2P network paths may require TURN; the default config uses STUN, and TURN is not provisioned by the archive. To add short-lived TURN credentials, set `globalThis.__CHAMELEON_ICE_SERVERS__` to an array of RTCIceServer objects before entering a room. Do not embed a permanent TURN username/password into a public bundle. Both P2P adapters read this configuration.

## Deploying the Google Apps Script backend

The backend source lives at `google-scripts/chameleon.gs`. It can be committed alongside the frontend. The public `/exec` URL in `adapters/google.ts` is not a credential. Actual room state and player tokens are stored at runtime, not in the source.

### One-time setup

1. Install Google's Apps Script CLI in the project:

   ```sh
   npm install -D @google/clasp
   ```

2. Enable the Apps Script API at <https://script.google.com/home/usersettings>.
3. Run `npx clasp login` and sign in with the Google account that owns the script. You need access to manage Apps Script projects and deployments; do not grant unrelated Drive, Docs or Cloud permissions unless a specific operation requires them.
4. Open the existing project in [Apps Script](https://script.google.com/home). Copy the **Script ID** from **Project Settings → IDs**, and the **Deployment ID** from **Deploy → Manage deployments**. The latter is also the ID in the existing `/macros/s/.../exec` URL. They are different identifiers.
5. Add these values to `.env` at the repository root (preserve any existing variables):

   ```dotenv
   GOOGLE_SCRIPT_ID="YOUR_SCRIPT_ID"
   GOOGLE_DEPLOYMENT_ID="YOUR_DEPLOYMENT_ID"
   ```

6. Ensure `.gitignore` includes:

   ```gitignore
   .env
   .env.*
   !.env.example
   .clasp.json
   .clasprc.json
   .gas-deploy/
   .gas-backup/
   node_modules/
   dist/
   e2e-failures/
   ```

   Never commit OAuth tokens, `~/.clasprc.json`, private credentials or real game data. Do not put deployment credentials in `VITE_` variables; those are exposed to the browser. IDs alone are not authentication credentials.

### Deploy from the terminal

```sh
npm run deploy:google
```

This command invokes `scripts/deploy-google.sh`, which loads and exports `.env`, clones the existing Apps Script project into a temporary directory, replaces its backend source, pushes it, and updates the specified deployment. It keeps the existing manifest, web app URL and Script Properties. Deploy when no games are in progress.

If the command is not yet registered, add this to the existing `scripts` object in `package.json`:

```json
"deploy:google": "bash scripts/deploy-google.sh"
```

The deployment script should contain the following (the project is assumed to contain exactly one existing top-level script file):

```bash
#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
set -a
source .env
set +a

: "${GOOGLE_SCRIPT_ID:?Missing script ID}"
: "${GOOGLE_DEPLOYMENT_ID:?Missing deployment ID}"

ROOT="$PWD"
CLASP="$ROOT/node_modules/.bin/clasp"
SOURCE="$ROOT/google-scripts/chameleon.gs"
test -f "$SOURCE"
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

cd "$STAGE"
"$CLASP" clone-script "$GOOGLE_SCRIPT_ID"

shopt -s nullglob
FILES=(*.gs *.js)
if [ "${#FILES[@]}" -ne 1 ]; then
  echo "Expected exactly one existing script file. Aborting."
  exit 1
fi

# Verify the target deployment before replacing the source.
DEPLOYMENTS=$("$CLASP" list-deployments)
if ! printf '%s\n' "$DEPLOYMENTS" | grep -F -- "$GOOGLE_DEPLOYMENT_ID" >/dev/null; then
  echo "Deployment ID not found in the selected project. Aborting."
  exit 1
fi

cp "$SOURCE" "${FILES[0]}"
"$CLASP" push --force
"$CLASP" update-deployment "$GOOGLE_DEPLOYMENT_ID"
```

**Important:** `clasp push` replaces the remote project's source files. The script stages the cloned project separately, preserves its manifest and refuses to deploy an unexpected top-level file layout. Review and back up the existing project before the first deployment, including any nested source files or libraries. Do not use this script to deploy unrelated Apps Script projects. See the [Clasp documentation](https://github.com/google/clasp) for command details.

### Updating game rules

`game/engine.mjs` and `google-wrapper.gs` are the sources for the generated backend. After changing them, regenerate the script with:

```sh
npm run build:google
```

Ensure `scripts/build-google.mjs` writes to `google-scripts/chameleon.gs`, or copy its generated output there before deployment if the build script still targets the old `google-apps-script.gs` path. The deployment command uploads `google-scripts/chameleon.gs` as-is; it does not regenerate it. Keep the shared engine, wrapper and generated backend in sync and commit the updated source.

Run `npm test` before deploying. Tests that read the generated backend should reference `google-scripts/chameleon.gs` as well.

### Manual deployment alternative

Replace the existing `Code.gs` with the contents of `google-scripts/chameleon.gs`, save, then select **Deploy → Manage deployments → Edit → New version → Deploy**. Keep the existing execute-as and access settings. Update the existing deployment rather than creating a separate one to retain the `/exec` URL. See [Google's deployment guide](https://developers.google.com/apps-script/concepts/deployments).

### Frontend and backend releases

The GitHub Pages workflow builds and deploys only the static frontend. Google deployment is a separate, explicit local command; no Google OAuth credentials are needed in GitHub Actions.

For a release that changes the shared rules or Google protocol, run tests, deploy the updated backend, then push the matching frontend changes. Test using a fresh room; avoid upgrading an active game. Frontend-only changes need only a Git push.

The frontend expects authenticated action receipts. The backend uses form POST, JSONP reads, a script lock, retry-safe request IDs and chunked Script Properties. Storage and execution quotas still apply; clean up obsolete rooms as needed. Google mode cannot reliably report online presence without an additional presence mechanism. The public endpoint is intended for trusted groups, not a hardened public service.

## Architecture

```
index.tsx / RoomTools.tsx
    └── GameTransport (start, stop, refresh, sendAction)
        ├── google.ts  → generated Apps Script wrapper → shared engine
        └── game/session.ts → shared engine (only elected host writes)
            └── Wire (start, stop, send, peers; opaque messages)
                ├── peerjs.ts
                └── trystero.ts
```

`game/engine.mjs` is a pure state transition/validation layer with `applyAction` and `viewFor`. Randomness happens only at the authority. All transports consume the same public/private view. `game/session.ts` adds request IDs, retry, snapshots, persistent backups, heartbeat, term/revision, majority acknowledgements and cooperative host election. Regular clients never call the engine to mutate game state. The host sends snapshots periodically and after each successful action; peers persist accepted and committed state in localStorage and sync missed revisions on reconnection. A new host uses the latest accepted state it has, so an in-flight, unconfirmed action can survive a host crash. Duplicate actions with retained receipt IDs do not apply twice. Votes and guesses can arrive concurrently within one ballot; stale actions from a different round/ballot are rejected. Backups contain token digests instead of raw tokens for other players.

When the host disappears, remaining browsers wait roughly 8–11 seconds, then attempt an election. Automatic progress needs a strict majority of the last known membership. With three players, two can continue; with two players, one cannot elect itself. This intentionally favors avoiding split brains over availability. When the old host reconnects, it can become an ordinary player. If the absent host had not voted, the new host can use **Skip** on an offline player during a ballot; existing submitted votes/guesses are retained and missing ones earn no points. An exited player remains in the room until removed in the lobby; quorum counts that player until removal. Browser suspension can delay failover, and this is a cooperative, small-room protocol, not a formally verified consensus implementation. Simultaneous membership changes, arbitrary partitions and malicious clients are not guaranteed safe.

### Important privacy tradeoff

**Full failover replicas contain the secret word, hidden roles, ballots and player credential digests.** The UI shows only the player's permitted view, but a person inspecting DevTools/localStorage can cheat. P2P is intended for trusted friends. Google mode keeps full state on the server and is preferable when anti-cheating matters. Browser backups persist after exit until local site data is cleared. The original Google mode uses tokens in JSONP query strings; do not share those URLs. P2P invite links contain room codes but no player credentials. Neither mode is designed for public competitive play or strong adversarial security.

## Rules reconciled with the original frontend

The shared game engine supports minimum/maximum counts, optional Chameleon voting, elimination, repeat ballots and voting history in all three modes:

- The host chooses a min/max range; count is randomly selected within the range. A 25% zero-Chameleon chance is preserved when enabled. The solo debug minimum is still 1; for multiplayer the count cannot exceed players minus one.
- Every eligible voter must vote or be skipped. Chameleons must also submit a first-ballot word guess or be skipped; when their votes are disabled, they submit only a guess. Guesses are private until the end. A guess alone no longer substitutes for a required vote.
- Ties result in a repeat ballot with no elimination or points. A uniquely selected player is eliminated, including a wrongly accused player. If more Chameleons remain and a meaningful vote is possible, the host opens the next ballot. A decisive no-one ballot ends the round. At 20 ballots the round ends to prevent an endless tie/storage growth. Eliminated players cannot vote or be targeted in later ballots.
- Decisive ballots award individual correct-vote/no-one/abstain points. Each uncaught Chameleon earns survival points when a decisive ballot leads to another ballot. At final reveal, uncaught Chameleons get escape points, caught Chameleons with a correct guess get the configured bonus and non-Chameleons get the configured penalty. Scores apply once at final reveal; new round retains totals and restart resets them.

Adjust `game/engine.mjs` to change these rules, then regenerate the Google script.

## Tests

From this directory (make sure `tsc` is on PATH; `npx -p typescript -c 'node scripts/test-session.mjs'` is an alternative):

```sh
node --test tests/engine.test.mjs tests/google.test.mjs
node scripts/test-session.mjs
npm run build:google
```

The first suite uses Node and a mocked Apps Script runtime. The second compiles the real TypeScript peer session and tests simulated peers, dropped command retry, concurrent votes, host failover, old-host rejoin, and two-player quorum behavior. The included browser tests are adapted to the receipt protocol and QR overlay; run them from the repository root with Vite running and Playwright installed:

```sh
npm run dev
# another terminal
npx playwright install chromium
npm run test:browser
```

Manual real-device smoke test (repeat for each adapter): create a room, scan QR with two other browser profiles/devices, change settings, play multiple ballots and reload a client. For P2P, close the host tab, wait for election, continue voting and rejoin the original host. Try Wi-Fi/cellular and temporarily interrupt the signaling network. Check the browser console and offline player indicators. For Google, verify the deployment receipt and score behavior. Verify live peer discovery, the production build, browser integration and real Google deployment before a public release.

The UI browser tests cover contextual help, settings tabs, custom endpoint routing, footer and responsive width. Commit `package-lock.json` after installing dependencies; use `npm ci` in CI when the lockfile is present.

## Flow-by-flow testing

Run `npm test` for the existing game-engine and Apps Script tests, the shared session simulation, and the new integrated flow and wire tests. Run just `npm run test:flows` to see each step. The new suite executes the actual Google adapter and generated Apps Script with mocked Google services and browser DOM/fetch, and the actual PeerJS and Trystero adapter code against simulated external APIs. It checks create/join, authorization, settings, private role views, delayed replication/response retry, simultaneous votes, rejected self-votes and premature reveal, ties with no eliminations or points, repeat votes, abstention, custom scoring, word guesses, restart, reconnection, and kicks. Wire-specific tests cover discovery, bidirectional messages, a large snapshot, and peer rediscovery. Tests with simulated services do not validate real ICE/TURN, public relays, actual Google deployment or React rendering.

For the full desktop/mobile two-browser suite, run the following in two terminals from the repository root after `npm install` and `npx playwright install chromium`:

```sh
npm run dev
# separate terminal
npm run test:multiplayer
```

`E2E_MODES=google,peerjs,trystero` (the default) selects the modes. Set `E2E_MODES=peerjs` to isolate one. Google traffic is intercepted and run against the real Apps Script code in a mock Google runtime; to test a real **test-only** deployment set `E2E_GOOGLE_URL` explicitly. Do not use your production deployment for test rooms. The test suite writes screenshots and text to `e2e-failures/` on a failure.

The original preparation environment could not run the full build or live two-browser checks; verify both locally before a public release. The host role now comes exclusively from the authoritative view, not the original creator flag, and a reconnect may elect either player. Wait until the connection has returned before sending the next action.
