# Deploying Sklad

For a single Linux VPS with Docker (Postgres, Redis, both apps and Caddy on one server), follow [deploy-vps.md](deploy-vps.md): it uses the files in `deploy/` and the Release workflow.

Two images, both built from the repo root because each imports `shared/`:

| Image | Dockerfile | Listens on | Health check |
|---|---|---|---|
| API | `backend/Dockerfile` | `3001` (`PORT`) | `GET /api/health`: 200, or 503 when the database is down |
| Web | `frontend/Dockerfile` | `3000` (`PORT`) | `GET /login`: 200 |

CI (`.github/workflows/ci.yml`) builds both images on every pull request, after lint, type checks, unit tests, the DB-backed tests on a throwaway Postgres and Redis, and the production builds. Do not deploy a commit whose CI is red.

## Build

```sh
docker build -f backend/Dockerfile -t sklad-api:<version> .
docker build -f frontend/Dockerfile \
  --build-arg NEXT_PUBLIC_API_URL=https://api.example.uz/api \
  -t sklad-web:<version> .
```

`NEXT_PUBLIC_API_URL` is compiled into the browser bundle and the Content-Security-Policy, so a web image belongs to one environment. The build fails without it.

## API configuration

Pass these as environment variables or an `--env-file`, never baked into the image (`.dockerignore` keeps every `.env` out of the build context). `.env.example` describes each one.

- Required: `DATABASE_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET` (each at least 32 characters, different from each other: `openssl rand -hex 32`), `FRONTEND_URL` (the web app's origin, used for CORS and links in emails).
- `REDIS_URL`: shared rate-limit storage. Without it each API instance counts on its own.
- `TRUST_PROXY`: set when a load balancer or reverse proxy sits in front, so rate limits see the client address.
- `LOG_FORMAT` (`json` by default in production) and `LOG_LEVEL` (`log` by default).
- `SWAGGER_ENABLED`: leave empty in production (`/api/docs` then answers 404).
- Payments (`CLICK_*`, `PAYME_*`) and push notifications (`EXPO_ACCESS_TOKEN`) as used.

The API refuses to start when a required variable is missing, a secret is a placeholder or too short, or a log setting is unknown.

## Release order

1. Back up the database (on Neon: create a branch or a restore point).
2. Apply migrations with the **new** API image, as a one-off container:
   ```sh
   docker run --rm --env-file api.env sklad-api:<version> npx prisma migrate deploy
   ```
   Never `prisma db push` or `migrate reset` against production: database-level invariants (currency checks, payment triggers) exist only in the migrations.
3. Start the new API containers, wait for `/api/health` to answer 200, then move traffic and stop the old ones. The API stops cleanly on `SIGTERM` (shutdown hooks close the database pool).
4. Start the new web containers.
5. Smoke test: sign in, open a sales document list, post and unpost a draft in a test company.

On an empty database the API seeds the system reference data at its first start. Create the first super-admin with `npm run create:superadmin` from a checkout (it is not in the image).

## Rollback

- **Application only** (no migration in the release): start the previous image tags again.
- **With migrations**: migrations are forward-only. Roll back the application only if the previous version works with the new schema (an added column or table is fine; a dropped or renamed one is not). Otherwise restore the backup taken in step 1, which loses the writes made since, or ship a fix forward.

Write each migration so that the previous application version still runs on it; this keeps a plain image rollback possible.
