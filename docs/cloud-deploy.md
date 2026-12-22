# Turning on accounts and online saving

The cloud service (`apps/cloud`, SPEC section 8.4) serves the editor and sign-in API from one address. The cloud and
checker Docker images passed a localhost release rehearsal, including HTTPS, authenticated writes, a restart and a
SQLite restore to a fresh volume. The public address, brand and real provider login are pending.

## 1. Choose the address

Use a subdomain of its own at the root, for example `https://archboard.<your-domain>/`. The service refuses a folder
(`https://example.org/archboard/`), and it refuses plain http unless the address is localhost. That address is `PUBLIC_URL`
below.

## 2. Choose how people sign in

There are two ways, and you can use both:

- **App accounts** (decision 59): a person creates an account on the site with a username and a password. You do not
  need to register anything first, so a class can start on the first day. Linking GitHub or Google comes later.
- **GitHub and Google**: you register an OAuth app for each one (section 3). People can sign in with them directly, or
  link them to an app account from the account menu (**Sign-in methods…**).

### App accounts

Set these in `.env`:

```sh
ARCHBOARD_PASSWORDS=1
# Recommended on a public address: creating an account then needs this code (at least 6 characters).
ARCHBOARD_SIGNUP_CODE=<a code you give your class>
# Behind Cloudflare Tunnel: the header that carries each visitor's address. The sign-in limits use it.
ARCHBOARD_CLIENT_IP_HEADER=CF-Connecting-IP
```

- **Sign-up code.** With `ARCHBOARD_SIGNUP_CODE` set:
  - creating an account needs the code;
  - a first sign-in with a GitHub or Google account that no one has linked is refused. The person creates an account
    first, then links it.

  Signing in always works. Change the code at any time (restart the service): existing accounts are not affected.
- **Client address.** Without `ARCHBOARD_CLIENT_IP_HEADER`, every visitor behind Cloudflare looks like the tunnel, so the
  per-address limit would be shared by everyone. Set it only when a proxy really sets that header: anyone can send it to
  an open port.
- **Limits.** Sign-in allows 10 tries per username, then 1 a minute. Per address, it allows 60 tries, then 30 a minute;
  this is generous because a classroom shares one address. Sign-up allows 30 per address, then 10 a minute. To change
  them, set `ARCHBOARD_RATE_SIGNIN_USER`, `ARCHBOARD_RATE_SIGNIN_IP` or `ARCHBOARD_RATE_SIGNUP_IP` to `burst/per minute`,
  for example `20/2`.
- **Keep it on once used.** Turning `ARCHBOARD_PASSWORDS` off later locks out everyone who has only a password. Their
  accounts and diagrams stay, and come back when you turn it on again.

#### Reset a forgotten password

There is no email, so people ask you. On the server, run:

```sh
docker exec archboard-cloud node --disable-warning=ExperimentalWarning dist/reset-password.js <username>
```

It prints a one-time code, for example `K7QX-M2PA-9RTD`, that works for one hour. The student then:

1. opens the sign-in page and chooses **Forgot your password?**;
2. types the username, the code and a new password.

That signs out every other session of theirs. A new code replaces an older one. Only a hash of the code is stored.

Someone who linked GitHub or Google can do this without you. They sign in with it, open **Sign-in methods…** in the
account menu, and set a new password: for ten minutes after that sign-in, the current password is not asked for.

## 3. Register the sign-in apps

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

## 4. Run it

```sh
docker build -f apps/cloud/Dockerfile -t archboard-cloud .
docker run -d --name archboard-cloud --restart unless-stopped \
  -p 127.0.0.1:8788:8788 -v archboard-data:/app/data \
  -e PUBLIC_URL=https://archboard.example.org/ \
  -e GITHUB_CLIENT_ID -e GITHUB_CLIENT_SECRET \
  archboard-cloud
```

Your HTTPS proxy (or Cloudflare Tunnel) forwards the address to `127.0.0.1:8788`. All diagrams live in `archboard-data:/app/data/archboard.db`.
A ready-to-use `compose.yaml` and `.env.sample` are included at the repository root (run `python3 -I tools/fetch_icons.py` before **every** build, also for an update: it writes the AWS icons that are bundled, and a service without its file shows a line icon; copy `.env.sample` to `.env`, then run `docker compose up -d --build`).

**Updating a service that already has a database:** take a backup first (below). The first start of the version with app
accounts moves the database to schema 2: every existing GitHub, Google or test sign-in becomes a linked sign-in of the
same account, so no one loses an account or a diagram. An older version cannot open a schema 2 database, so restore the
backup if you ever need to go back.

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

## 5. Try it without any provider (local only)

From the repository root, after building the editor and the service:

```sh
PUBLIC_URL=http://localhost:4320/ PORT=4320 ARCHBOARD_DEV_LOGIN=1 ARCHBOARD_DB=./data/test.db \
ARCHBOARD_STATIC=apps/editor/dist node --disable-warning=ExperimentalWarning apps/cloud/dist/server.js
```

Open http://localhost:4320/ and choose "Sign in with a test account". `ARCHBOARD_DEV_LOGIN` only works with a localhost
address. Add `ARCHBOARD_PASSWORDS=1` (and, if you like, `ARCHBOARD_SIGNUP_CODE=...`) to try app accounts too.

## What the service keeps about a person

For each person the service keeps:

- for each GitHub or Google account they sign in with, the provider and its id number for them;
- for an app account, the username and a one-way scrypt hash of the password (never the password itself), plus a reset
  code's hash while one is waiting;
- a display name (the username for an app account);
- their diagrams.

It keeps no email address and no picture. "Delete account" in the editor removes the person, every way they sign in,
their sessions and all their diagrams. Keeping people's names and diagrams on your server is your decision; this note is here so you can
make it knowingly.
