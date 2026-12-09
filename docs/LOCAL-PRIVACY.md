# Keep local secrets local

The template needs no credentials to inspect public pages. Keep personal `.env*`
files, SSH keys, browser profiles and cloud credentials out of the agent's working
folder. Use an isolated browser profile without saved logins. Never export a
personal profile, cookie jar, storage state or authorization header into research.

All `.env*` names are ignored by Git and excluded from Docker build contexts,
including nested site apps. Use a differently named, placeholder-only file such
as `env.example` if you need to document required variables. Ignore rules do not
remove files already tracked or purge Git history: if a real credential was
committed, revoke/rotate it first and review history separately.

Common Playwright authentication-state folders (`playwright/.auth/`, `.auth/`)
are ignored too. Screenshots and research notes are deliberately not all ignored:
they are part of the cloning evidence. Review them for private information before
committing or sharing. Arbitrary state filenames are not detected automatically.

Git ignores and Docker does not receive `.npmrc*` files from the source tree, so private-registry
tokens cannot silently enter image layers. Public dependencies need none. Private
registries require a reviewed BuildKit secret mount, not copying a token file.
Runtime environment variables passed through Compose remain available to the app;
never use real credentials for unreviewed generated code.

`docker compose up dev --build` publishes on **127.0.0.1:3001** by default, not
every network interface. Host-side loopback binding is separate from Next.js
listening inside the container. Production Compose still publishes port 3000.
For direct local development use:

```text
npm run dev -- --hostname 127.0.0.1
```

Do not expose the development server to the Internet. If you deliberately need a
LAN device preview, review the generated code and use an isolated network; changing
the host binding is an explicit opt-in, not a security boundary around the agent.

Before a Vercel deployment, inspect the diff and `public/` assets; anything under
`public/` is served as public content. Do not put secrets in `NEXT_PUBLIC_*`
variables: Next.js embeds those values in browser bundles at build time.
