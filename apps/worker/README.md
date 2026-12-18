# Service email worker

The API writes staff invitations, verification, recovery and order messages to the database outbox. Run the worker alongside the API to deliver them.

| Command from repository root | Purpose |
|---|---|
| `npm run start -w @silver-medical/worker` | Poll continuously until SIGINT or SIGTERM. |
| `npm run start -w @silver-medical/worker -- --once` | Drain messages due now and exit. |
| `npm run test -w @silver-medical/worker` | Exercise leases, retry limits, competing consumers and mailbox deduplication using SQLite. |

Development uses the API's database at `.local/commerce/store.sqlite`. Set `SILVER_SQLITE_PATH` for an isolated instance. Read messages from `.local/commerce/mailbox/<message-id>.json` or set `SILVER_MAILBOX_DIR`. These local files contain recipient addresses and time-limited account tokens. Keep them inside an ignored private directory.

In production set `NODE_ENV=production`, `DATABASE_URL`, `SMTP_HOST` and `SMTP_FROM`. Set `SMTP_USER` and `SMTP_PASS` together for authenticated relays. The default port is 587 with required STARTTLS. Set `SMTP_PORT=465` for implicit TLS. A database-backed lease lasts five minutes. An SMTP 5xx response closes the message as failed. Other delivery failures back off from 30 seconds to one hour, with eight total attempts. Operators can inspect the `state`, `attempts` and `next_attempt` columns of `service_messages`. Run the worker under a process supervisor that restarts after an unexpected exit.

SMTP delivery is at least once. If the relay accepts a message immediately before a worker crash, a retry can deliver it again with the same Message-ID. The file mailbox deduplicates by message ID. Worker logs contain the message identifier, state and attempt count.
