# Legz & Co — Developer vs Owner logins

Two admin logins (Randy, Dec 25 2026). Same Manus sign-in; the role comes
from which openId signs in. Server routers enforce the split — hiding a
button is never the security.

| | Owner (Heather) | Developer (Randy) |
|---|---|---|
| DB role | `management_admin` | `super_admin` |
| Store settings, products & pricing | ✅ | ✅ |
| Orders, refunds, fulfillment | ✅ | ✅ |
| Appearance (fonts/colors/themes) | ✅ | ✅ |
| Publish / pause / resume / rollback | ✅ | ✅ |
| Modules on/off (OFF/DRAFT), blog, support | ✅ | ✅ |
| Connect Square + catalog import | ✅ | ✅ |
| Module AUTO mode (incl. ops channel AUTO: website/social/email/…) | ❌ | ✅ |
| Module credentials/config (Twilio, AI keys…) | ❌ (host env only) | ✅ |
| Diagnostics, command center, env/health | ❌ | ✅ |
| Payments kill switch, held Square events | ❌ | ✅ |
| Square disconnect, hard product delete | ❌ | ✅ |
| Publish history snapshots, danger zone | ❌ | ✅ |

Customers (`user`) get none of the above.

## Assigning the logins (host env, never chat)

```
DEVELOPER_OPEN_ID=<Randy's Manus openId>
STORE_OWNER_OPEN_ID=<Heather's Manus openId>
OWNER_OPEN_ID=<legacy alias for Developer; keep until DEVELOPER_OPEN_ID is set>
```

On sign-in the matching role is written to the user row
(`shared/roles.ts: roleForOpenId`, applied in `server/db.ts` upsert).
Developer wins if an openId is somehow in both. To find an openId: sign in
once, then read it from the `users` table (or Manus app user list) and set
the env value on the host; next sign-in applies the role.

Matrix source of truth: `shared/roles.ts` (`PERMISSIONS`, `DEVELOPER_ONLY`,
`can()`). Enforcement: `ownerProcedure` / `developerProcedure` in
`server/_core/trpc.ts`, plus in-mutation guards for AUTO mode and the
payments kill switch. Tests: `server/roles.test.ts`.
