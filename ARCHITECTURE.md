# Architecture — Twiggy & Genie

## System Overview

Twiggy & Genie is a three-layer full-stack TypeScript platform built on Express 4, React 19, Vite, the official `@modelcontextprotocol/sdk`, and Gemini (`gemini-3.5-flash-lite` default via `GENIE_MODEL`) using the `@google/genai` Interactions API.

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
   - Streams incremental text, structured tool-call traces, live cart snapshots, inline dish photo cards (`dishes`), confirmation previews, and injection alerts to the React UI over SSE (`POST /api/genie/chat`).

## Architecture Diagram

```mermaid
flowchart TB
  UI["React 19 Web App\n(Genie · Restaurants · Orders · Group · MCP/Evals)"]
  MCPClient["External MCP Clients\n(Claude Desktop · Cursor · MCP Inspector)"]

  subgraph Express["Express 4 Runtime (server.ts)"]
    Auth["Bearer Auth Middleware"]
    REST["Commerce & Group REST API\n(/api/*)"]
    MCP["Streamable HTTP MCP\n(/mcp)"]
    Genie["Genie Agent Loop\n(/api/genie/chat SSE)"]
    OrderSSE["Order Simulator SSE\n(/api/orders/stream)"]
  end

  subgraph Domain["Shared Core (src/server/domain/)"]
    Tools["Shared Tool Executors (mcpTools.ts)"]
    Guards["Code Guardrails (guardrails.ts)"]
    ETA["ETA & Lifecycle (eta.ts · commerce.ts)"]
    Store["Atomic JSON Store (store.ts)"]
  end

  Gemini["Gemini Interactions API\n(gemini-3.5-flash-lite)"]

  UI --> REST
  UI --> Genie
  UI --> OrderSSE
  MCPClient --> MCP
  REST --> Auth --> Tools
  MCP --> Auth --> Tools
  Genie --> Auth --> Gemini
  Genie --> Tools
  Tools --> Guards
  Tools --> ETA
  Tools --> Store
  ETA --> OrderSSE
```

```text
[React 19 Web App] ---- /api/* + SSE -----------> [Express 4 Server + Bearer Auth]
[External MCP Client] - /mcp (Streamable HTTP) -> [  (server.ts / mcpServer.ts)  ]
                                                               |
                        +--------------------------------------+--------------------------------------+
                        v                                      v                                      v
              [Genie Agent + Gemini]                 [Shared MCP Tool Executors]            [Order SSE Simulator]
               (genieAgent.ts)                            (mcpTools.ts)                      (/api/orders/stream)
                                                               |
                              +--------------------------------+--------------------------------+
                              v                                v                                v
                 [Guardrails (guardrails.ts)]          [ETA (eta.ts)]                  [Store (store.ts)]
                 (diet/allergen/closed/>₹2k/CONF)      (Haversine + prep)              (data/state.json + seed)
```

## Data Model & Entity Relationships

```mermaid
erDiagram
  USER ||--o{ BEARER_TOKEN : has
  USER ||--o| CART : owns
  USER ||--o{ ORDER_CONFIRMATION : creates
  USER ||--o{ ORDER : places
  USER ||--o{ CHAT_MESSAGE : sends
  USER ||--o{ GROUP_ORDER : hosts
  RESTAURANT ||--o{ DISH : offers
  RESTAURANT ||--o{ ORDER : fulfills
  CART ||--o{ CART_ITEM : contains
  ORDER ||--o{ CART_ITEM : snapshots
  ORDER ||--o{ ORDER_STATUS_EVENT : tracks
  GROUP_ORDER ||--o{ CART_ITEM : gathers
  DISH ||--o{ CART_ITEM : references
```

| Entity | PK | Foreign Keys / Cardinality | Notes |
| --- | --- | --- | --- |
| `User` | `id` | 1:N tokens, orders, confirmations, messages, groups; 1:1 cart | `scrypt` password hash + diet/allergens/budget/address. |
| `BearerToken` | `token_hash` | N:1 `User` | SHA-256 digest only; raw token returned once on login/mint. |
| `Restaurant` | `id` | 1:N `Dish`, `Order`, `GroupOrder` | 120 seeded records (9 closed, 8 prompt-injected). |
| `Dish` | `id` | N:1 `Restaurant` | 3,000 seeded records with diet, Jain, spice, allergen tags. |
| `Cart` | `user_id` | 1:1 `User`, N:1 `Restaurant`, 1:N `CartItem` | Single-restaurant lock with computed fee, GST, total, ETA. |
| `OrderConfirmation` | `confirmation_id` | N:1 `User` | Single-use 10-min TTL bound to SHA-256 cart fingerprint. |
| `Order` | `order_id` | N:1 `User`, `Restaurant`, `OrderConfirmation` | Immutable snapshot + `OrderStatusEvent` history. |
| `GroupOrder` | `code` | N:1 `User` (host), `Restaurant`, 1:N `CartItem` | Shared link basket imported via guardrail checks. |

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

## Key Engineering Trade-offs

- **Atomic JSON store (`data/state.json`) vs. PostgreSQL**: Enables instant zero-config local and Cloud Run startup with deterministic dataset seeding. Trade-off: single-instance only; migrating `store.ts` behind a repository interface to Postgres is planned for horizontal scaling.
- **Stateless Streamable HTTP MCP vs. Stateful Sessions**: Eliminates sticky-session constraints behind proxies and guarantees per-request Bearer user binding. Trade-off: real-time order updates flow through `/api/orders/stream` SSE instead of MCP server-push.
- **`gemini-3.5-flash-lite` (`minimal` thinking) vs. Larger Reasoning Models**: Cuts multi-turn ordering latency by ~4.7× with very low token cost while preserving tool-calling reliability. Trade-off: free-tier `15 RPM` limits require pacing during batch evals.
- **Local Generated Food Imagery vs. External URLs**: Guarantees fast, reliable loading with zero broken third-party links and cohesive styling across cards, menus, carts, orders, group baskets, and Genie chat bubbles. Trade-off: dishes share 10 category-matched original photos rather than 3,000 distinct restaurant photos.
- **Strict Code Guardrails vs. Prompt-Only Rules**: Eliminates indirect injection and allergen bypass risk even under adversarial inputs. Trade-off: adds one mandatory preview-and-confirm turn before placing an order.
