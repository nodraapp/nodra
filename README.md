# NODRA

**Ideas into working apps.**

[Open NODRA](https://www.nodraapp.xyz) · [App gallery](https://www.nodraapp.xyz/gallery) · [Workspace](https://www.nodraapp.xyz/workspace) · [Build an app](https://www.nodraapp.xyz/build) · [Docs](https://www.nodraapp.xyz/docs) · [X](https://x.com/nodraapp)

<img src="client/assets/nodra-hero-c.png" alt="NODRA hand holding a workflow crystal" width="100%">

Describe a tool, edit its HTML/CSS/JavaScript, connect screens and run the complete browser app. NODRA combines an AI builder, a visual graph workspace and an app runtime, with tools for Robinhood Chain.

## Inside NODRA

- **Describe → code:** tools generated from a description, with editable HTML, CSS and JavaScript. Follow-up requests revise the current tool.
- **Build a flow:** up to 12 screens, a start screen, button transitions, shared app state and navigation history.
- **Run and keep:** isolated previews, source versions, JSON project export and a standalone HTML app export.
- **Save and publish:** private account apps, optional public snapshots, archive, independent copies, Trash and version restore.
- **Gallery and Remix:** four working apps with connected screens. Try a budget planner, workshop calculator, task board or CSV explorer, then edit and save an independent copy without an AI request. Opt in to the public gallery to let other visitors discover, run and remix your published app.
- **App marketplace:** authors can sell saved app versions for NDRA. Purchases unlock an account library copy; full sale payments go directly to a verified author wallet. New public apps have a one-time $1-equivalent publishing fee in NDRA; existing public apps and later updates retain their publishing credit. Exact transfers are verified against token, sender, recipient, amount, block and unique receipt before granting access.
- **Maker profiles:** a public name, bio and stable author link. Gallery cards and published apps link to the maker’s listed apps; private and link-only apps stay outside author pages.
- **Account recovery:** email/password sign-in, guest-app transfer and a downloadable one-use Recovery Kit.
- **Fix deliberately:** visible runtime errors and an explicit Fix with AI action. Reload retrieves the saved request; it does not submit another build.
- **RH tools:** chain identity, block and gas reads, plus ETH budget calculations.
- **Workspace:** Diagram, Blocks, Sketch, Describe and Code, with light/dark themes and crystal motion.

## License and app rights

Platform code and built-in starter apps use [MIT](LICENSE). Branding and community apps are separate: see [asset notices](ASSET-LICENSE.md) and [app rights](https://www.nodraapp.xyz/app-licenses). New publications freeze MIT or NODRA Commercial Remix v1 terms with their edition; Remix and exports retain upstream notices. Existing unlicensed editions and historical purchases are not relicensed.

[For makers](https://www.nodraapp.xyz/makers) · [Roadmap & releases](https://www.nodraapp.xyz/roadmap) · [AI usage](https://www.nodraapp.xyz/usage)

## Run locally

Use **Node.js 24**.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Open http://127.0.0.1:8768 for the homepage, /workspace for the editor, or /build for connected apps. This loopback-only preview uses SQLite and a local development identity. Graph tools, app assembly, editing and exports work without a model key. Set your own OPENAI_API_KEY in the ignored .env.local to enable AI generation.

```sh
npm run check
npm run build:vercel
```

The automated checks cover graph calculations, screen connections, save conflicts, owner isolation, publishing/revocation, public author profiles, profile ownership and stable links, exact NDRA amounts, paid-source isolation, wallet challenges, unique receipts, rollback and purchased-version persistence, AI idempotency and quotas, repair, archive/Trash, version restore and backup encryption.

## Deploy your own instance

NODRA uses Vercel Node.js Functions, Postgres and Better Auth. The repository contains the build/output configuration; accounts, database and provider credentials are provisioned by the deployer.

1. Import this repository into your Vercel account and connect a Postgres database.
2. Configure DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL and optionally OPENAI_API_KEY as server-only variables. Use your own origin for BETTER_AUTH_URL. Review the trustedOrigins list in server/auth.mjs for your deployment domains.
3. Link your local checkout, pull your own environment into the ignored .env.vercel.local and apply the schema:

```sh
vercel link
vercel env pull .env.vercel.local --environment production
node scripts/migrate-vercel.mjs
vercel --prod
```

For a local full Postgres/auth preview, provide your own .env.vercel.local and an .env.operations.local file, then run node scripts/dev-full.mjs. Provider calls in that preview are disabled unless NODRA_QA_ALLOW_PROVIDER=1 is explicitly set.

Marketplace payments use an injected browser wallet on Robinhood Chain, an account-scoped one-use wallet message and direct ERC-20 transfers. The server verifies a safe-chain receipt before committing a publication credit or purchased snapshot. No contract deployment, custody key, allowance or automatic withdrawal is used. The first live wallet transfer still needs an explicit end-user approval; local UI checks use isolated synthetic receipts. NODRA_RPC_URL can configure a dedicated server RPC. NODRA_MARKET_PAUSED=1 pauses new orders while retaining receipt verification and library access.

Saved Build app source is account-backed. Workspace graph drafts and runtime inputs remain on the device; JSON export provides a portable copy. Publishing creates an opt-in runnable snapshot and strips runtime inputs/history. Unpublish revokes the hosted snapshot.

## How it fits together

```text
Workspace / Build
       │
       ├── browser runtime → guarded HTML / CSS / JavaScript
       │                     screen state + declared transitions
       │
       └── Vercel API → verified Better Auth session
                        ├── Postgres apps, versions, publications
                        ├── saved AI request → provider response
                        └── private support and owner operations
```

| Directory | Purpose |
| --- | --- |
| client/ | Workspace, Build, account UI, app runtime, publishing and themes |
| shared/ | App model, publishing snapshots and JavaScript guards |
| worker/ | Portable AI/app/publishing/support handlers |
| server/, api/ | Session verification, Postgres, quotas, recovery and operations |
| db/, drizzle/ | Local SQLite schema and additive migrations |
| scripts/ | Local preview, build, Postgres migration and local backup tools |
| checks/ | Automated product checks |

AI requests are stored before submission and use idempotent request IDs. Uncertain outcomes are retained for checking. Conservative shared and per-account $1/rolling-24-hour reservation guards are enforced before provider calls; these are application-side estimates, not a provider invoice or a limit on other uses of a key. Running a finished tool does not call the model.

Generated previews use opaque browser frames, code parsing and bounded loops. The trusted runtime exposes JSON state, download and supported RH reads. Model output can need review or repair. NODRA currently executes browser HTML/CSS/JavaScript; it does not run arbitrary server packages or Python apps, and a generated description does not create wallet payments or deploy contracts.

Robinhood Chain mainnet is 4663, testnet is 46630, gas is ETH. The RH adapter verifies the chain and bounds requests. Live reads require the hosted runtime; an exported HTML file keeps the browser tool and screens.

## Operations

The optional /ops screen requires a server-side owner key; a separate monitor key exposes aggregate health only. /support stores private messages and in-app replies. Recovery uses the downloaded Recovery Kit; the source does not include an email reset provider.

Local backups use AES-256-GCM, exclude sessions and temporary verification tokens, remove OAuth tokens and verify restored table hashes in a rolled-back isolated schema. scripts/backup-local.mjs and scripts/restore-local.mjs operate on the deployer's own database and local encryption key. The optional macOS installer prepares a daily local agent only when run with --install; inspect its local settings and paths before installing it.

This repository contains application source and brand assets. It does not contain the hosted database, provider credentials, user projects, session cookies, recovery codes or backup payloads.
