# Deployment readiness audit

> **Historical record (marked 2026-12-16).** Written before any deployment. Since then the owner has deployed the application on Railway with Supabase PostgreSQL, first at `c226022` and now at `c0e8b48` (https://mywarehouse.up.railway.app), and run the workflow there. Current state: [SUBMISSION](SUBMISSION.md). The text below is kept as written.

Claude Code, 2026-12-15. Checked: code `33ef0d0`, the Dockerfile, [DEPLOYMENT.md](DEPLOYMENT.md), configuration, database scripts, migrations, seed, smoke test and CI.

**Verdict: ready for a first demo deployment by a careful operator. Not ready for real warehouse data.** Nothing has been deployed, and no hosted check has been run. This audit changed no code. It read the files and the results of the local rehearsals, and added one: a dump and restore between two local databases.

> **Checked again on 2026-12-15 for `c226022`** ([final delivery](FINAL_DELIVERY.md)): Dockerfile, infrastructure, migrations and configuration are unchanged. The image rehearsal and the 100 provisioning checks pass on this commit. **What prevents a deployment today:** RV-02 is open, the release is not on `main`, and D-037 is not approved. The operator's machine had no `psql`; [DEPLOYMENT.md](DEPLOYMENT.md#1-before-you-start) now shows how to use Docker instead.

## What is in good order

- The image installs from the lockfile, runs as a non-root user and contains no secrets. It stops cleanly on SIGTERM.
- Wrong settings stop the app at start: missing origins, no explicit TLS choice, `sslmode` inside a URL, or trust in every proxy.
- The app connects with a low-privilege role. The database-owner password never reaches the app host.
- Certificates are always verified. The rehearsal proves that an unknown certificate is refused.
- The managed-host database script checks its own result and fails on excess privileges.
- Tables are in a private schema. Logs leave out request bodies and parameters.

## Missing before the first deployment

| # | Needed | Who |
|---|---|---|
| 1 | Railway and Supabase accounts. Decide on the plan and cost | Owner |
| 2 | The release merged to `main`, and approval of D-037 (Dockerfile) | Owner |
| 3 | `psql` 17 on the operator's machine, and this repository installed | Operator |
| 4 | A decision on who receives the demo passwords. Anyone with the manager password can change all data | Owner |
| 5 | The hosted checks in [DEPLOYMENT.md](DEPLOYMENT.md) §4. D-032 stays provisional until they pass | Operator |

## Findings

Severity is for a hosted demo. "Documented" means that DEPLOYMENT.md now has the instruction. No code was changed.

| ID | Severity | Finding | Status |
|---|---|---|---|
| DR-01 | **High** | **Too many database connections.** The app opens up to 10. In session mode, Supabase's smallest sizes allow [about 15 per user and database](https://supabase.com/docs/guides/database/prisma/prisma-troubleshooting). While a new version replaces the old one, both run and could ask for 20, so requests fail | Documented: `DATABASE_POOL_MAX=5` |
| DR-02 | **High** | **Automatic deploys can run before the migration.** Railway deploys when its branch changes. New code on an old schema fails | Documented: turn automatic deploys off, migrate, then deploy |
| DR-03 | **High** | **No rollback for data.** Migrations have a tested way back only for empty or test data. Supabase's free plan has [no automatic backups](https://supabase.com/docs/guides/platform/backups) | Documented: take a dump first, and how to roll back. Dump and restore were rehearsed locally: row counts matched and the privilege check passed |
| DR-04 | Medium | **Values from the local `.env` fill the gaps.** `db:migrate`, `db:seed` and `smoke` read it for any variable that is not set in the shell. A forgotten `SEED_*` value gives the hosted site a local password or user name | Documented: check before seeding |
| DR-05 | Medium | **Repeating the seed resets accounts.** It sets both passwords again, ends their sessions, reactivates the users and overwrites the warehouse name and currency | Documented |
| DR-06 | Medium | **Wrong proxy setting.** If `TRUST_PROXY` is missing, all visitors share one sign-in limit, and ten wrong passwords lock out everyone for 15 minutes. If it is too high, the limit can be avoided | Check in §4 |
| DR-07 | Medium | **Public sign-in page with two shared accounts.** There is no second factor, no password change and no user screen. Changing a password means running the seed | Accepted for a demo only |
| DR-08 | Medium | **Nobody is told when the app fails.** Railway calls the health address [only during a deployment](https://docs.railway.com/deployments/healthchecks). There are no alerts, metrics or error tracking | Documented: use an outside monitor |
| DR-09 | Medium | **A free Supabase project [pauses after about a week without activity](https://supabase.com/docs/guides/platform/free-project-pausing).** The demo is then down until it is restored | Documented: open the site the day before |
| DR-10 | Low | **Secrets in shell history,** if typed as `export NAME=value` | Documented: prompt without echo |
| DR-11 | Low | Base images and the pnpm version are pinned by tag, not by digest. No image or dependency scan runs in CI | Open |
| DR-12 | Low | CI does not build the image. `pnpm test:image` is run by hand, last on `c226022` | Open |
| DR-13 | Low | One running copy only. The sign-in limit is in memory, and business actions in a warehouse run one at a time | By design (D-016, D-018) |

The limits of both hosts can change. Read the linked pages again on the day.

## Likely operator mistakes

| Mistake | What happens | Safe way |
|---|---|---|
| Pooler port 6543 instead of 5432 | Transaction mode, never tested with this app | Port 5432 |
| User name without `.<project-ref>` | Sign-in to the database fails | `wms_runtime.<project-ref>` |
| `provision.sql` on Supabase | Refused: it needs a superuser | `provision-managed.sql` |
| Origin with a slash at the end, or another domain | The app does not start, or every sign-in is refused | Exact `https://…` value |
| `MIGRATION_DATABASE_URL` or `SEED_*` set on Railway | The owner password is on the app host | Only the variables in §3 |
| `demo:setup` on a database that should stay clean | Demo records cannot be deleted | Only on a new demo database |
| A new terminal halfway through | `NODE_ENV`, TLS and passwords are gone, and `.env` fills in | Start again at §2 step 3 |

## Rollback

| Problem | Possible | Not possible |
|---|---|---|
| Bad app version, same schema | Redeploy the previous version | — |
| Bad migration | Migrations run in one transaction, so a failed one changes nothing | Going back after it succeeded and new data was written |
| Wrong data | Correct it with a new adjustment | Deleting or editing history |
| Demo data no longer wanted | Use a new database | Cleaning the old one |
| Leaked runtime password | Set new passwords, run `provision-managed.sql` again, update Railway, redeploy | A change without a short interruption |

## Never proven

Supabase's real administrator role, custom roles through its pooler, its certificate, Railway's build, proxy and shutdown, HTTPS cookies and response times. The local rehearsal uses simulated or private replacements for all of these.
