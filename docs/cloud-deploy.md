# Turning on accounts and online saving

The cloud service (`apps/cloud`, SPEC section 8.4) serves the editor and sign-in API from one address. The cloud and
checker Docker images passed a localhost release rehearsal, including HTTPS, authenticated writes, a restart and a
SQLite restore to a fresh volume. The public address, brand and real provider login are pending.

## 1. Choose the address

Use a subdomain of its own at the root, for example `https://archboard.<your-domain>/`. The service refuses a folder
(`https://example.org/archboard/`), and it refuses plain http unless the address is localhost. That address is `PUBLIC_URL`
below.

## 2. Register the sign-in apps

GitHub (start with this one):

1. Go to github.com → Settings → Developer settings → OAuth Apps → New OAuth App.
2. Set **Homepage URL** to `PUBLIC_URL`.
3. Set **Authorization callback URL** to `PUBLIC_URL` + `auth/github/callback`.
4. Copy the Client ID. Then generate a client secret and copy it too.

Google (optional):

1. Go to console.cloud.google.com → APIs & Services.
2. On the OAuth consent screen, choose External and add the scopes `openid` and `profile`.
3. Go to Credentials → Create credentials → OAuth client ID → Web application.
4. Under Authorised redirect URIs, add `PUBLIC_URL` + `auth/google/callback`.
5. Copy the client ID and the client secret.

For a separate real GitHub sign-in test on this computer, register the callback
`http://127.0.0.1:8788/auth/github/callback` and set `PUBLIC_URL=http://127.0.0.1:8788/`.
Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in the server's environment. Keep the client secret outside the repository.
[GitHub OAuth app registration](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app)

## 3. Run it

```sh
docker build -f apps/cloud/Dockerfile -t archboard-cloud .
docker run -d --name archboard-cloud --restart unless-stopped \
  -p 127.0.0.1:8788:8788 -v archboard-data:/app/data \
  -e PUBLIC_URL=https://archboard.example.org/ \
  -e GITHUB_CLIENT_ID -e GITHUB_CLIENT_SECRET \
  archboard-cloud
```

Your HTTPS proxy (or Cloudflare Tunnel) forwards the address to `127.0.0.1:8788`. All diagrams live in `archboard-data:/app/data/archboard.db`.
A ready-to-use `compose.yaml` and `.env.sample` are included at the repository root (run `python3 -I tools/fetch_icons.py` before building so AWS icons are bundled, copy `.env.sample` to `.env`, then run `docker compose up -d --build`).

## Backup and restore

Create a live snapshot with the SQLite backup API and copy it to private backup storage. Use a new filename each time.
The command verifies the snapshot and refuses to overwrite an existing file.

```sh
docker exec archboard-cloud node --disable-warning=ExperimentalWarning backup.mjs /app/data/snapshot-01.db
docker cp archboard-cloud:/app/data/snapshot-01.db ./snapshot-01.db
```

A snapshot includes account, diagram and session data. Restore into a new, empty volume and test that instance before
pointing a production proxy at it. For a rehearsal using the snapshot still in the original volume:

```sh
docker volume create archboard-restore
docker run --rm -v archboard-data:/original:ro -v archboard-restore:/app/data --entrypoint node archboard-cloud \
  -e "const fs = require('node:fs'); fs.copyFileSync('/original/snapshot-01.db', '/app/data/archboard.db', fs.constants.COPYFILE_EXCL)"
```

Start a separate cloud container with the restored volume, port and corresponding `PUBLIC_URL`. Verify an authenticated
diagram read and write. The local release rehearsal is reproducible with `tools/check_release_docker.py` after building
`archboard-cloud:local-qa` and `archboard-checker:local-qa`. The test uses disposable fixtures.

## Name check

The preliminary public search found active architecture diagramming products using the exact working name. Record an
approved release name before public rollout. [Archboard at getarchboard.app](https://getarchboard.app/) ·
[ArchBoard at getarchboard.com](https://getarchboard.com/about/) ·
[WIPO guidance on target-market searches](https://www.wipo.int/en/web/madrid-system/how_to/search/index)

## 4. Try it without any provider (local only)

From the repository root, after building the editor and the service:

```sh
PUBLIC_URL=http://localhost:4320/ PORT=4320 ARCHBOARD_DEV_LOGIN=1 ARCHBOARD_DB=./data/test.db \
ARCHBOARD_STATIC=apps/editor/dist node --disable-warning=ExperimentalWarning apps/cloud/dist/server.js
```

Open http://localhost:4320/ and choose "Sign in with a test account". `ARCHBOARD_DEV_LOGIN` only works with a localhost
address.

## What the service keeps about a person

For each person the service keeps:

- the provider (GitHub or Google);
- the provider's id number for them;
- a display name;
- their diagrams.

It keeps no email address, no picture and no password. "Delete account" in the editor removes the person, their sessions
and all their diagrams. Keeping people's names and diagrams on your server is your decision; this note is here so you can
make it knowingly.
