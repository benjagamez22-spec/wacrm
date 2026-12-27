# Public API (`/api/v1`)

The public API lets you drive your wacrm instance from your own
scripts and automations â€” send messages, manage contacts, launch
broadcasts â€” without going through the dashboard UI.

> **Status:** stable. Authentication, scopes, rate limiting, the
> messages / contacts / conversations / broadcasts endpoints, and
> outbound event [webhooks](#webhooks) all ship now.

## Authentication

Every request authenticates with an **API key**, sent as a bearer
token:

```
Authorization: Bearer crm_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

Keys issued before the prefix change remain valid. New keys use the
neutral `crm_live_` prefix.

Keys are **account-scoped**: a key acts on exactly one account, the
one it was created in. There is no cross-account access.

### Creating a key

In the dashboard: **Settings â†’ API keys â†’ New API key**. Only
**admins and owners** can create keys.

1. Give the key a name (after the integration that will use it).
2. Grant the **scopes** it needs â€” nothing more (see below).
3. Copy the key. **The full key is shown exactly once.** wacrm
   stores only a SHA-256 hash, so it can never be shown again. If you
   lose it, revoke it and create a new one.

### Revoking a key

**Settings â†’ API keys â†’ Revoke.** Revocation is effective on the
key's next request. Revoked keys stay in the list as an audit trail.

## Scopes

A key can do only what its scopes allow â€” independent of who created
it. Grant the minimum.

| Scope                | Allows                                   |
| -------------------- | ---------------------------------------- |
| `messages:send`      | Send WhatsApp messages                   |
| `messages:read`      | Read messages and delivery status        |
| `contacts:read`      | List and read contacts                   |
| `contacts:write`     | Create and update contacts               |
| `conversations:read` | List and read conversations              |
| `broadcasts:send`    | Launch broadcast campaigns               |
| `webhooks:manage`    | Register and manage outbound webhooks    |
| `agenda:read`        | Read availability, appointments, messages, resources and services |
| `agenda:write`       | Book, reschedule and cancel appointments; take messages |
| `knowledge:read`     | Search the account AI knowledge base     |

A key with **no scopes** still authenticates and can call
`GET /api/v1/me` â€” useful for verifying a key works.

## Response envelope

Every response uses one of two shapes:

```jsonc
// success
{ "data": { /* ... */ } }

// failure
{ "error": { "code": "forbidden", "message": "This API key is missing the 'messages:send' scope" } }
```

Branch on `error.code` (stable); `error.message` is for humans and
may be reworded.

| Status | `code`         | Meaning                                          |
| ------ | -------------- | ------------------------------------------------ |
| 401    | `unauthorized` | Missing / malformed / unknown / revoked / expired key |
| 403    | `forbidden`    | Valid key, but missing the required scope        |
| 429    | `rate_limited` | Per-key rate limit exceeded                      |
| 400    | `bad_request`  | Malformed input                                  |
| 404    | `not_found`    | No such resource                                 |
| 500    | `internal`     | Server error                                     |

## Rate limits

Requests are limited **per key**: **120 requests per minute**. On a
`429`, these headers tell you when to retry:

- `Retry-After` â€” seconds until the window resets
- `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`

> The limiter is in-memory and **per process**. A single-instance
> deploy (the common case for a self-hosted fork) is fine as-is. If
> you scale to multiple instances, swap the limiter for a shared
> store (Redis/Upstash) â€” see the note at the top of
> `src/lib/rate-limit.ts`. The limit is otherwise unenforced across
> instances.

## Endpoints

### `GET /api/v1/me`

Returns the account a key is bound to and the scopes it carries.
Requires only a valid key (no scope). Use it to verify a key works
and to discover its scopes.

```bash
curl https://your-crm.example.com/api/v1/me \
  -H "Authorization: Bearer crm_live_xxx"
```

```json
{
  "data": {
    "account": { "id": "â€¦", "name": "Acme Inc" },
    "key": { "id": "â€¦", "scopes": ["messages:send"] }
  }
}
```

### `POST /api/v1/messages`

Send a WhatsApp message to a phone number. Scope: `messages:send`. You
pass an **E.164 number**, not an internal id â€” the endpoint
finds-or-creates the contact + conversation, then sends.

```bash
curl -X POST https://your-crm.example.com/api/v1/messages \
  -H "Authorization: Bearer crm_live_xxx" \
  -H "Content-Type: application/json" \
  -d '{ "to": "+14155550123", "type": "text", "text": "Hi ðŸ‘‹" }'
```

`type` is `text` (default), `template`, or a media kind (`image` /
`video` / `document` / `audio`). Media needs `media_url` (and optional
`filename`); `text` doubles as the caption. `template` needs a
`template` object:

```jsonc
{
  "to": "+14155550123",
  "type": "template",
  "template": {
    "name": "order_update",
    "language": "en_US",
    "params": ["A123"]        // positional body vars, or a structured object
  },
  "reply_to_message_id": "<uuid>"   // optional; must be in the same conversation
}
```

Response (201):

```json
{
  "data": {
    "message_id": "â€¦",
    "whatsapp_message_id": "wamid.â€¦",
    "conversation_id": "â€¦",
    "contact_id": "â€¦",
    "contact_created": true
  }
}
```

Domain error codes beyond the table above: `whatsapp_not_configured`
(400), `meta_error` (502 â€” the request reached Meta and it rejected the
send), `template_malformed` (500).

### `GET /api/v1/contacts`

List contacts, newest first. Scope: `contacts:read`. Paginated (see
[Pagination](#pagination)). Optional filters: `?search=` (matches name
or phone) and `?tag=<tagId>`.

```json
{
  "data": [
    {
      "id": "â€¦", "phone": "+14155550123", "name": "Jane Doe",
      "email": null, "company": "Acme", "avatar_url": null,
      "tags": [{ "id": "â€¦", "name": "vip", "color": "#3b82f6" }],
      "created_at": "â€¦", "updated_at": "â€¦"
    }
  ],
  "meta": { "next_cursor": "â€¦" }
}
```

### `POST /api/v1/contacts`

Create a contact. Scope: `contacts:write`. `phone` (E.164) is required;
`name`, `email`, `company`, and `tags` (an array of tag names, created
if missing) are optional. **Find-or-create by phone:** an existing
match returns `200` with the existing contact; a new contact returns
`201`. The response body is the serialized contact (same shape as the
list rows above).

### `GET` / `PATCH /api/v1/contacts/{id}`

Read or update one contact. Scopes: `contacts:read` / `contacts:write`.
`PATCH` updates only the fields you send (`name`, `email`, `company`);
pass `tags` (an array of tag names) to replace the contact's tags. A
contact in another account returns `404`.

### `GET /api/v1/conversations`

List conversations, newest first. Scope: `conversations:read`.
Paginated. Optional filters: `?status=` (`open` / `pending` / `closed`)
and `?contact_id=`. Each conversation embeds its contact + tags.

### `GET /api/v1/conversations/{id}`

Read one conversation. Scope: `conversations:read`. `404` if it belongs
to another account.

### `GET /api/v1/conversations/{id}/messages`

List a conversation's messages, newest first. Scope: `messages:read`.
Paginated. Each message includes its `direction` (`inbound` /
`outbound`), `status` (delivery state), `whatsapp_message_id`, and
`content_*`. The conversation is verified to belong to your account
first (`404` otherwise).

### `POST /api/v1/broadcasts`

Launch a template broadcast to a list of recipients. Scope:
`broadcasts:send`. The broadcast + its recipient rows are persisted
immediately and the sends fan out in the background, so the call
returns fast â€” poll `GET /api/v1/broadcasts/{id}` for progress.

```bash
curl -X POST https://your-crm.example.com/api/v1/broadcasts \
  -H "Authorization: Bearer crm_live_xxx" \
  -H "Content-Type: application/json" \
  -d '{
        "name": "July promo",
        "template_name": "promo_july",
        "template_language": "en_US",
        "recipients": [
          { "to": "+14155550123", "params": ["Jane"] },
          { "to": "+14155550124" }
        ]
      }'
```

Recipients are capped at **1000 per request** â€” split larger sends.
Invalid phone numbers are dropped and counted as `rejected`. Response
(202):

```json
{
  "data": {
    "broadcast_id": "â€¦",
    "status": "sending",
    "total_recipients": 2,
    "accepted": 2,
    "rejected": 0
  }
}
```

### `GET /api/v1/broadcasts/{id}`

Broadcast status + counts. Scope: `broadcasts:send`. `status` moves
`sending` â†’ `sent`; `delivered_count` / `read_count` keep climbing as
Meta delivery webhooks arrive. `404` for another account's broadcast.

## Agenda

The agenda lives in wacrm (migration `041_agenda.sql`). An agent
(voice, WhatsApp or a script) reads availability, then books one of the
slots that were actually offered. Offers expire after **30 minutes** and
are intentionally not addressable across accounts.

Scopes: `agenda:read` for the GET/POST availability calls and the list
endpoints, `agenda:write` for appointments and messages.

These endpoints (and `/api/v1/knowledge/search`) also accept Retell's
custom-function envelope `{ "name": "â€¦", "call": { â€¦ }, "args": { â€¦ } }`
in addition to a flat JSON body. When the envelope is present, the
caller's phone is read from `call.from_number` (falling back to
`call.retell_llm_dynamic_variables.user_number`, `call.metadata.phone`
and finally `args.phone`), and new appointments/messages are marked
`created_by: "voice"`.

### `POST /api/v1/agenda/availability`

Body (all optional except a date window):

```jsonc
{
  "date": "2026-12-30",          // one business-local day, OR:
  "from": "2026-12-30",          // inclusive range, max 31 days
  "to": "2027-01-05",
  "resource_id": "â€¦",            // optional if the account has one doctor
  "resource": "Consultorio",     // or pick by name
  "service": "Consulta",         // defaults to the first active service
  "preferred_time": "16:00",     // optional HH:MM, picks the closest slots
  "limit": 8                     // default 8, max 50
}
```

Response (200):

```jsonc
{
  "data": {
    "resource": { "id": "â€¦", "name": "Consultorio", "timezone": "America/Mexico_City" },
    "service": "Consulta",
    "duration_min": 30,
    "timezone": "America/Mexico_City",
    "dates": ["2026-12-30"],
    "offer_id": "â€¦",               // null when there are no free slots
    "offer_expires_at": "2026-12-23T16:00:00.000Z",
    "total_free": 13,
    "limit": 8,
    "slots": [
      { "starts_at": "2026-12-30T15:00:00.000Z", "ends_at": "2026-12-30T15:30:00.000Z", "date": "2026-12-30", "time": "09:00", "weekday": 3 }
    ]
  }
}
```

The dates are business-local dates; `starts_at`/`ends_at` are UTC
instants and `date`/`time` are the same slots in the doctor's timezone.

### `POST /api/v1/agenda/appointments`

Scope `agenda:write`. Books a slot that belongs to a live `offer_id`:

```jsonc
{
  "phone": "+525512345678",      // E.164; finds or creates the contact
  "name": "Ana PÃ©rez",
  "offer_id": "â€¦",
  "starts_at": "2026-12-30T15:00:00.000Z",
  "notes": "Primera vez"
}
```

Returns `201` with the appointment (including local times and the
contact). Errors: `400 not_offered` (the start time was not in that
offer), `409 offer_expired`, `409 slot_unavailable` (the slot is no
longer free), `409 slot_taken` (another booking won a race).

### `GET /api/v1/agenda/appointments`

Scope `agenda:read`. Query: `phone`, `contact_id`, `status`
(`scheduled` | `rescheduled` | `cancelled` | `completed` | `no_show`),
`from`/`to` (ISO instants, filtering by `starts_at`: `from <= starts_at
< to`), `limit` (default 50, max 100) and `order` (`asc` default,
`desc`). Always scoped to the key's account.

### `PATCH /api/v1/agenda/appointments/{id}`

Scope `agenda:write`. Reschedules atomically: the old row becomes
`cancelled` and a new row becomes `rescheduled`. Body:
`{ "offer_id": "â€¦", "starts_at": "â€¦" }`. The new slot must be a live
offer for the **same** resource and service/duration. If the new slot
collides, nothing changes â€” the old appointment stays in force.

### `POST /api/v1/agenda/appointments/{id}/cancel`

Scope `agenda:write`. Cancels an active appointment, keeps the row as
history and frees the slot. Cancelling twice returns `409 not_active`.

### `GET` / `POST /api/v1/agenda/messages`

Recados (messages taken by the agent, usually outside office hours).
POST body: `{ "phone": "â€¦", "name": "â€¦", "text": "â€¦", "resource_id": "â€¦" }`.
GET accepts `?phone=` and `?limit=` (default 50, max 100). Scope
`agenda:read` / `agenda:write`.

### `POST /api/v1/agenda/appointments/lookup`

Scope `agenda:read`. Tool-friendly lookup of the caller's upcoming
active appointments: finds the contact by the call phone (or
`args.phone`) and returns up to five `scheduled`/`rescheduled` rows,
earliest first.

### `POST /api/v1/agenda/appointments/reschedule`

Scope `agenda:write`. Body variant of the PATCH above for Retell:
`{ "appointment_id": "â€¦", "offer_id": "â€¦", "starts_at": "â€¦" }`.

### `POST /api/v1/agenda/appointments/cancel`

Scope `agenda:write`. Body variant of `/{id}/cancel` for Retell:
`{ "appointment_id": "â€¦" }`.

### `GET /api/v1/agenda/resources`

Scope `agenda:read`. Returns the active resources (doctors/consultorios)
with their timezone and work hours, plus the active service catalog.
The first call for an account lazily creates the default
`Consultorio` (Monâ€“Fri 09:00â€“18:00, Sat 09:00â€“14:00, 30-minute slots,
60-minute minimum notice) and the `Consulta` service (30 minutes).

## Knowledge base

### `POST /api/v1/knowledge/search`

Scope `knowledge:read`. Searches the account's AI knowledge base
(`ai_knowledge_documents` / `ai_knowledge_chunks`) for the Retell voice
agent's `buscar_conocimiento` function. Body (flat or Retell envelope):
`{ "query": "â€¦", "limit": 5 }`; limit is clamped to 1â€“10. Uses semantic
search when the account has an embeddings key and lexical full-text
search otherwise. Response:

```json
{
  "data": {
    "query": "horario de atenciÃ³n",
    "results": [{ "content": "Horario de atenciÃ³n: lunes a viernesâ€¦" }],
    "count": 1,
    "semantic": false
  }
}
```

## Pagination

Every list endpoint pages the same way. Request a page size with
`?limit=` (default 50, max 100) and read the next page with the opaque
`meta.next_cursor` from the previous response:

```
GET /api/v1/contacts?limit=50
â†’ { "data": [ â€¦ ], "meta": { "next_cursor": "eyJâ€¦" } }

GET /api/v1/contacts?limit=50&cursor=eyJâ€¦
â†’ { "data": [ â€¦ ], "meta": { "next_cursor": null } }   // last page
```

Cursors are keyset-based (stable under concurrent inserts). Pass the
cursor back verbatim â€” don't parse it. `next_cursor: null` means the
last page.

## Webhooks

Rather than polling, register an endpoint and wacrm will POST to it when
things happen in your account. **Migration required:** apply
`supabase/migrations/028_webhook_endpoints.sql`.

### Events

| Event                    | Fires when                                        |
| ------------------------ | ------------------------------------------------- |
| `message.received`       | An inbound message arrives from a contact         |
| `message.status_updated` | A message you sent changed delivery status        |
| `conversation.created`   | A new conversation is opened for a contact        |

### Managing endpoints

All under scope `webhooks:manage`.

- `POST /api/v1/webhooks` â€” register `{ "url": "https://â€¦", "events": ["message.received"] }`. `url` must be `https://`. **The response includes `secret` exactly once** â€” store it to verify signatures; wacrm keeps only an encrypted copy.
- `GET /api/v1/webhooks` â€” list your endpoints (never returns the secret).
- `GET /api/v1/webhooks/{id}` â€” read one.
- `PATCH /api/v1/webhooks/{id}` â€” update `url`, `events`, or `is_active` (re-enabling clears the failure counter).
- `DELETE /api/v1/webhooks/{id}` â€” remove one.

```bash
curl -X POST https://your-crm.example.com/api/v1/webhooks \
  -H "Authorization: Bearer crm_live_xxx" \
  -H "Content-Type: application/json" \
  -d '{ "url": "https://example.com/hooks/events", "events": ["message.received"] }'
# â†’ 201 { "data": { "id": "â€¦", "url": "â€¦", "events": [...], "secret": "whsec_â€¦" } }
```

### Delivery payload

Every delivery is a POST with this envelope; `id` is a unique per-
delivery uuid you can dedupe on, and `data` varies by `event`:

```json
{
  "id": "8f3câ€¦",
  "event": "message.received",
  "occurred_at": "2026-07-01T12:00:00.000Z",
  "account_id": "â€¦",
  "data": { /* per-event, see below */ }
}
```

`data` by event:

```jsonc
// message.received
{ "conversation_id": "â€¦", "contact_id": "â€¦", "whatsapp_message_id": "wamid.â€¦", "content_type": "text", "text": "Hi ðŸ‘‹" }
// conversation.created
{ "conversation_id": "â€¦", "contact_id": "â€¦" }
// message.status_updated
{ "whatsapp_message_id": "wamid.â€¦", "conversation_id": "â€¦", "status": "delivered" }
```

Headers: `X-Crm-Event`, `X-Crm-Webhook-Id`, and `X-Crm-Signature`.

### Verifying the signature

`X-Crm-Signature: t=<unix_seconds>,v1=<hex>` where `v1 =
HMAC-SHA256(secret, "${t}.${rawBody}")`. Recompute it over the **raw
request body** and compare in constant time; reject if `t` is more than
a few minutes old (replay protection).

```js
const [, t, v1] = header.match(/t=(\d+),v1=([0-9a-f]+)/);
const expected = crypto.createHmac('sha256', secret)
  .update(`${t}.${rawBody}`).digest('hex');
const ok = crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(v1));
```

### Delivery semantics

Delivery is **best-effort**: a single attempt per event with a short
timeout, and **redirects are not followed**. `message.status_updated`
covers messages wacrm stores (inbox + API sends), not broadcast-only
sends, and â€” because providers re-send and re-order status callbacks â€”
the same status may arrive more than once or out of order; **dedupe on
`id` and don't assume ordering**. Each consecutive failure increments
`failure_count`; after enough consecutive failures the endpoint is
auto-disabled (`is_active: false`) â€” re-enable it with `PATCH` (which
resets the counter). Durable retry-with-backoff (a delivery queue) is a
future enhancement; today, treat missed deliveries as possible and
reconcile with the read endpoints when it matters.

**Target restrictions (SSRF).** The `url` must be `https://` and must
resolve to a public address â€” requests to `localhost`, private/RFC1918
ranges, link-local (incl. cloud metadata `169.254.169.254`), and similar
internal targets are refused at delivery time.

## Roadmap

The public API now covers messaging, contacts, conversations,
broadcasts, and outbound webhooks â€” the full scope of
[#245](https://github.com/ArnasDon/wacrm/issues/245). Future ideas
(deals/pipelines, templates, flows, a delivery queue for webhooks) are
not yet scheduled.

