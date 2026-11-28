# Chameleon

A simple vibe coded multiplayer game for friends. 

Create a room, share a QR code, give clues and vote to find the Chameleon. Supports Google Apps Script, PeerJS and Trystero.

## Run locally

Requires Node.js 22 or later. From the repository root:

```sh
npm ci
npm run dev
```

Open http://localhost:5180. Use `npm run build` to build the production website and `npm run preview` to preview the build locally.

## Play

- Enter your name, select a connection mode and create or join a room.
- Use **Settings** to choose a custom Google Apps Script deployment URL or restore the default.
- Use **Share / QR** to invite friends and **?** for instructions on each screen.
- The host can configure rules and scoring under **Game settings**, using the **Game** and **Points** tabs.
- Use **Exit room** to return to the opening screen.

All players must use the same connection mode. Google Apps Script is the default; PeerJS and Trystero connect browsers using their respective discovery services.

## Deploy the frontend to GitHub Pages

1. Create an empty GitHub repository named `chameleon` (or another name of your choice).
2. From the repository root, commit and push the project, including `.github/workflows/pages.yml` and `package-lock.json`. For a new repository using SSH:

   ```sh
   git init
   git branch -M main
   git add .
   git commit -m "Initial Chameleon release"
   git remote add origin git@github.com:YOUR_USERNAME/chameleon.git
   git push -u origin main
   ```

   Use your configured SSH host alias in place of `github.com` if you have multiple GitHub accounts. If the repository already has an origin, keep it.
3. On GitHub, open **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
4. Open **Actions → Deploy Chameleon to GitHub Pages**. If the first workflow did not start, choose **Run workflow**, select `main` and run it.
5. After deployment succeeds, the game is available at `https://YOUR_USERNAME.github.io/chameleon/` (or the corresponding repository name). **Settings → Pages** shows the published URL.

Future pushes to `main` run the tests, build the frontend and deploy `dist/` automatically. The Google backend is deployed separately.

## Deploy the Google Apps Script backend

The backend lives in `google-scripts/chameleon.gs`. The default web app URL is configured in `src/adapters/google.ts`.

### One-time setup

1. Run `npm ci` to install the included Google Clasp CLI.
2. Enable the Apps Script API at https://script.google.com/home/usersettings.
3. Run `npx clasp login` and sign in with the Google account that owns the existing Apps Script project.
4. Open that project in https://script.google.com/home. Copy the **Script ID** from **Project Settings → IDs** and the **Deployment ID** from **Deploy → Manage deployments**.
5. Copy `.env.example` to `.env` in the repository root and fill in your values:

   ```dotenv
   GOOGLE_SCRIPT_ID=your_script_id
   GOOGLE_DEPLOYMENT_ID=your_deployment_id
   ```

   The script ID identifies the project, and the deployment ID identifies the existing web app. Local configuration and credentials are excluded from Git.

### Deploy

```sh
npm run deploy:google
```

This loads `.env`, clones the existing Apps Script project into a temporary directory, updates its script, and publishes a new version of the existing deployment. The current manifest and public `/exec` URL are retained. The script expects a project with exactly one top-level JavaScript source file. Deploy between games.

To deploy manually, replace `Code.gs` with the contents of `google-scripts/chameleon.gs`, save, and choose **Deploy → Manage deployments → Edit → New version → Deploy**. Keep the existing web app settings and enable the V8 runtime.

### Update the shared rules

The Google backend is generated from `src/game/engine.mjs` and `google-scripts/google-wrapper.gs`. After editing either source, regenerate and deploy:

```sh
npm run build:google
npm test
npm run deploy:google
```

Commit the updated source and generated `google-scripts/chameleon.gs` together. The deployment command uploads that file as-is. Push frontend changes to GitHub separately.

## Project structure

```text
.github/workflows/  GitHub Pages deployment
src/
  index.html       HTML entry point
  main.tsx         React entry point
  App.tsx          Game screens
  components/      Dialogs and room tools
  styles/          CSS and SCSS
  data/            Game topics
  adapters/        Connection adapters
  game/            Shared rules and session logic
google-scripts/    Apps Script source and generated backend
scripts/           Build, deployment and test scripts
tests/             Automated tests and browser tests
reports/           Local test output and backups (ignored)
dist/              Production build (ignored)
```

The React frontend uses a shared rules engine across all three connection modes. Google Apps Script runs the backend on Google; the peer-to-peer modes use a host browser. The game supports adjustable scoring, repeated ballots, reconnecting players and QR invitations.

## Game rules

- The host selects a minimum and maximum number of Chameleons. When enabled, a zero-Chameleon round has a 25% chance.
- Eligible players vote or are skipped. Chameleons guess the word on the first ballot; whether they can vote is configurable.
- Ties award no ballot points and eliminate nobody. A decisive ballot eliminates the selected player or ends the round if no one is selected.
- Further ballots continue while the round requires them, up to 20 ballots. Eliminated players cannot vote or be targeted in later ballots.
- Points follow the configured scoring rules. Totals update at the final reveal, carry over to the next round and reset when the host restarts the game.

## Tests

```sh
npm test
npm run test:flows
npm run build
```

The automated suite covers rules, the Apps Script adapter, session handling and simulated multiplayer flows. To run the browser suites, install Chromium and start Vite:

```sh
npx playwright install chromium
npm run dev
```

In another terminal:

```sh
npm run test:browser
npm run test:multiplayer
```

Use `E2E_MODES=google,peerjs,trystero` to select connection modes, or `E2E_MODES=peerjs` to test one. Browser tests use a simulated Google backend by default. To use a separate test deployment, set `E2E_GOOGLE_URL` to its `/exec` URL. Test failure output is written to `reports/e2e-failures/`.
