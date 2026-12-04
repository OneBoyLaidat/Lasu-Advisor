# LASU Advisor

LASU Advisor is a Next.js 16 + Supabase academic advising application for students, lecturers/level advisers, HODs, Deans, and administrators.

## Authentication

- Students register and sign in with a matriculation/registration number plus password. The browser derives an internal, non-deliverable Supabase email credential; students never enter, view, or verify an email address.
- Staff authenticate with their real email and password. Administrators create staff accounts through the protected server route.
- Supabase Email confirmation must be disabled for student self-registration. Staff accounts are created as confirmed by the server-side Admin API.

## Local setup

1. Copy `.env.example` to `.env.local` and fill the values.
2. Apply `supabase/migrations/202612040001_fresh_lasu_advisor_architecture.sql` to a new Supabase project. It replaces the legacy schema, so export data before applying it to an existing project.
3. Enable Realtime replication for `public.messages` in Supabase Dashboard.
4. Run `npm install`, then `npm run dev`.

## Deployment

Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and server-only `SUPABASE_SERVICE_ROLE_KEY` in Vercel. Vercel uses `npm install` (not `npm ci`) until the lockfile is regenerated in a trusted local environment; this resolves the currently committed stale lockfile. Deploy with `npm run build`.

## End-to-end test profiles

Set a strong `TEST_PROFILE_SEED_SECRET` in Vercel, then make one authenticated request after the database migration has been applied:

```bash
curl -X POST https://lasuadvisor.vercel.app/api/bootstrap/test-profiles -H "x-test-profile-secret: YOUR_SECRET"
```

The response supplies these reusable test accounts, all with password `LasuTest!2026`:

| Role | Identifier |
| --- | --- |
| Student | `CSC/26/0001` |
| Lecturer / adviser | `lecturer.test@lasuadvisor.test` |
| HOD | `hod.test@lasuadvisor.test` |
| Dean | `dean.test@lasuadvisor.test` |
| Admin | `admin.test@lasuadvisor.test` |

The route is disabled unless its secret is configured and is idempotent, so it can safely be retried. Remove `TEST_PROFILE_SEED_SECRET` after verification to disable it.

## Result verification

OCR runs in the browser. A result can be submitted only where the normalized matriculation/registration number is found in OCR text. The code never extracts, compares, or validates a name. For production-grade document provenance, upload the original document to a private Storage bucket and invoke the same `submit_ocr_result` RPC only after the server-side OCR job records its text.
