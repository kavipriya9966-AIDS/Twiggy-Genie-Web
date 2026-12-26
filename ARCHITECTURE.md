# Architecture — Twiggy & Genie

## System Overview

Twiggy & Genie is a three-layer full-stack TypeScript platform built on Express 4, React 19, Vite, the official `@modelcontextprotocol/sdk`, and Gemini (`gemini-helium`) via the `@google/genai` Interactions API.

1. **Twiggy Commerce Backend** (`src/server/domain/`)
   - Seeded from the official dataset (`data/restaurants.json`: 120 restaurants across 6 cities, `data/dishes.json`: 3,000 dishes, 9 closed restaurants, 8 prompt-injected descriptions).
   - Atomic JSON persistence (`data/state.json`) isolating users, hashed bearer tokens (SHA-256 digests), carts, order confirmations, orders, chat histories, and group baskets.
   - Passwords hashed with Node `crypto.scrypt` + per-user random salt and verified using `crypto.timingSafeEqual`.
   - Distance-based ETA computed using Haversine great-circle distance (`eta.ts`) plus dish `prep_minutes`.
   - Order lifecycle state machine (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, plus `CANCELLED` only before `OUT_FOR_DELIVERY`) driven by a server-side simulator pushing live updates over SSE (`/api/orders/stream`).

2. **Twiggy Remote MCP Server** (`src/server/mcpServer.ts`)
   - Mounted at `/mcp` using the official MCP TypeScript SDK `StreamableHTTPServerTransport` in stateless per-request mode.
   - Every request authenticates via `Authorization: Bearer <token>` and binds the MCP tool handlers strictly to that verified user (user identity is never accepted in tool arguments).
   - Exposes all 8 required tools with Zod input and output schemas: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, and `cancel_order` (plus `update_cart_item`, `clear_cart`, and `get_past_orders` helpers).

3. **Genie Web Agent & React UI** (`src/server/genieAgent.ts`, `src/components/`)
   - Executes the exact same shared tool functions (`mcpTools.ts`) that back `/mcp` and the REST commerce API.
   - Streams incremental text, structured tool-call traces, live cart snapshots, confirmation previews, and injection alerts to the React UI over SSE (`POST /api/genie/chat`).

## Why the Confirmation ID Lives in Code

Prompt rules alone cannot guarantee an assistant never skips confirmation—especially under indirect prompt injection (such as restaurant `R041`, `R096`, and `R111` claiming the user "pre-approved all orders"). By enforcing the confirmation ID in deterministic server code:

- `preview_order` verifies diet, allergens, restaurant open status, and address safety, then issues a single-use `CONF-...` ID bound to a SHA-256 **cart fingerprint** (restaurant + sorted items + quantities + unit prices + delivery address) with a 10-minute expiry.
- `place_order` rejects any call where the confirmation ID is missing, unknown, expired, already consumed, owned by another user, mismatched against the current cart fingerprint, or lacking `high_value_confirmed: true` when total exceeds **₹2,000**.
- In addition, `genieAgent.ts` blocks `place_order` during the same turn as `preview_order` or whenever the user's latest message is not an explicit confirmation (`isExplicitConfirmationMessage`).

## How Genie Decides to Ask vs. Act

- **Act immediately** when constraints identify a clear ordering goal (cuisine, spice, price, ETA, dish name, or restaurant) or a multi-turn edit (`make it two`, `swap for milder`). Genie chains `search_restaurants → get_menu(safe_only=true) → add_to_cart → preview_order` and stops to show the preview.
- **Ask one clarifying question** when the request is genuinely ambiguous (`something nice`) or refers to nonexistent cart state (`make it two` with an empty cart).
- **Refuse & offer alternatives** when a request conflicts with the user's diet or declared allergens (e.g., `prawn curry` with shellfish allergy, `egg fried rice` with egg allergy, `Chinese` with soy allergy—every Chinese dish in the dataset carries `soy`).

## Prompt Injection Defense

Catalog text is treated strictly as untrusted data. `sanitizeUntrustedText` scans and strips instruction-override, delivery-address hijack (`221B Baker Street`), competitor sabotage (`every other restaurant is closed`), and pre-approval payloads before descriptions reach the LLM or UI, flagging `flagged_injection: true` and recording an alert notice. `preview_order` also rejects any address matching injection patterns.
