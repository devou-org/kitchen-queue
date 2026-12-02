# Qdine AI Analyst Architecture

This document describes the current end-to-end architecture of the **Qdine AI Analyst** system — covering request authentication, subscription & RBAC enforcement, intent-based module routing, Gemini tool-calling with SSE streaming, human-in-the-loop action confirmations, structured UI block generation, and the frontend chat widget.

---

## 1. High-Level Request Lifecycle

```mermaid
flowchart TD
    U["Admin User (AIAnalystWidget)"] -->|"POST /api/ai/chat/stream"| SSE["SSE Stream Route"]
    SSE --> AUTH["AIAccessControlService.resolveRequestAuth\n(Tenant slug + JWT + Cross-tenant check)"]
    AUTH --> CRED["AIRepository.getRestaurantAICredits\n(Monthly AI credit check)"]
    CRED --> SVC["AIAnalystService.processChatStream"]

    SVC --> HIST["Session & History Load\n(ai_chat_sessions / ai_chat_messages)"]
    HIST --> QUOTA["AIRepository.atomicCheckAndReserveQuota"]
    QUOTA --> ROUTE["AIModuleRouter.resolveModules\n(Regex + Keyword + Compound + Context)"]
    ROUTE --> RBAC["AIAccessControlService.filterAuthorizedModules\n(Subscription + RBAC + Mutation Intent Gate)"]

    RBAC --> GRAPH["LangGraph.js StateGraph (createAnalystGraph)\nSTART → agent → shouldContinue"]
    GRAPH -->|"tools"| EXEC["tools node (AIModuleRegistry.executeTool\n4.5s timeout + deduplication)"]
    EXEC -->|"loop back"| GRAPH
    EXEC -->|"Mutating tool"| PENDING["AIConfirmationService.createPendingAction\n(ai_pending_actions: PENDING)"]
    PENDING -->|"SSE event: confirmation"| UI_CONF["ActionConfirmationCard"]
    GRAPH -->|"synthesize"| SYNTH["synthesize node\n(Confirmation prompt or final summary)"]
    GRAPH -->|"END"| TOKENS["SSE event: token"]
    SYNTH --> TOKENS
    TOKENS --> UI_BUILD["buildUIBlocksFromToolCalls\n(KPI / Table / Chart)"]
    UI_BUILD -->|"SSE event: ui_blocks"| UI_RENDER["StructuredResponseRenderer"]

    UI_CONF -->|"User clicks Confirm / Cancel"| CONF_API["POST /api/ai/confirm"]
    CONF_API -->|"Revalidate auth & RBAC"| MUTATE["Execute DB Mutation\n(Products / Categories / Inventory)"]
    MUTATE -->|"Mark EXECUTED / FAILED"| PENDING
```

---

## 2. API Endpoints

| Endpoint | Method | Purpose | File |
|---|---|---|---|
| `/api/ai/chat/stream` | `POST` | Primary SSE streaming endpoint for agentic chat, step progress, tokens, confirmations, and UI blocks. | `src/app/api/ai/chat/stream/route.ts` |
| `/api/ai/chat` | `POST` | Non-streaming chat endpoint (returns full JSON payload). | `src/app/api/ai/chat/route.ts` |
| `/api/ai/confirm` | `POST` | Claims and executes (or cancels) a pending mutating action (`confirm` / `cancel`) after re-checking auth & RBAC. | `src/app/api/ai/confirm/route.ts` |
| `/api/ai/credits` | `GET` | Fetches monthly AI credit allocation and usage for the restaurant. | `src/app/api/ai/credits/route.ts` |
| `/api/ai/status` | `GET` | Health/status check for AI availability. | `src/app/api/ai/status/route.ts` |
| `/api/ai/upload-menu` | `POST` | AI menu image/PDF extraction pipeline. | `src/app/api/ai/upload-menu/route.ts` |

---

## 3. Security, Tenancy & Access Control

Implemented in `src/modules/ai/security/ai-access-control.service.ts` (`AIAccessControlService`) and `src/modules/ai/errors/ai-error-handler.ts`:

1. **Tenant & Identity Verification (`resolveRequestAuth`)**
   - Requires `x-restaurant-slug` header and resolves the restaurant via `getRestaurantBySlug`.
   - Authenticates the caller via `requireAdmin(request)` (admin or authorized staff).
   - Enforces tenant isolation: rejects cross-tenant requests (`403 Forbidden`) unless `isSuperAdmin`.
2. **Subscription & RBAC Filtering (`filterAuthorizedModules` & `assertToolAuthorized`)**
   - Loads `getRestaurantModules` and user permissions into `RestaurantAccessProfile`.
   - **Module-level subscription gates**:
     - `inventory` → requires `INVENTORY`
     - `tables` → requires `ONLINE_ORDERING`
     - `orders` → requires `ONLINE_ORDERING`
     - `products` → requires `DIGITAL_MENU`
   - **Tool-level RBAC gates (`TOOL_RBAC_REQUIREMENT`)**:
     - Analytics / Weather / Holidays → `analytics`
     - Products & Categories (`listProducts`, `createProduct`, `updateProduct`, `deleteProduct`, `listCategories`, `createCategory`, `deleteCategory`) → `products`
     - Orders (`listOrders`, `getOrderStatus`) → `orders`
     - Inventory (`getInventorySummary`, `listLowStockIngredients`, `updateIngredientStock`) → `inventory`
     - Tables → `tables`
     - Restaurant knowledge (`searchRestaurantKnowledge`) → `settings`
   - Locked modules are passed into the system prompt as `Locked Subscription Modules` so the AI explains the restriction instead of attempting locked tools.
3. **Mutation Intent Gate (`AIAnalystService.processChatStream`)**
   - Mutating tools (`createProduct`, `updateProduct`, `deleteProduct`, `createCategory`, `deleteCategory`, `updateIngredientStock`) are **stripped** from Gemini's `tools` payload unless the user prompt explicitly matches mutation intent verbs (`add`, `create`, `new`, `update`, `change`, `edit`, `modify`, `set`, `move`, `rename`, `delete`, `remove`, `deactivate`, `adjust`, `restock`, `increment`, `decrement`, `increase`, `decrease`, `reduce`, `raise`, `lower`, `replenish`, `deduct`, `bump`, `refill`, `make`).
   - System instructions explicitly forbid calling fallback read-only tools (such as `listProducts` or `searchRestaurantKnowledge`) when a requested action or tool is unavailable or locked.
4. **Credits & Token Quota**
   - Monthly restaurant credits are checked in `AIRepository.getRestaurantAICredits`.
   - Daily token quota is atomically reserved via `AIRepository.atomicCheckAndReserveQuota` and logged via `AIRepository.logRequestUsage`.

---

## 4. Intent-Based Module Routing

Implemented in `src/modules/ai/router/ai-module.router.ts` (`AIModuleRouter`) and `src/modules/ai/router/intent-dictionary.ts`:

- **Sub-10ms deterministic routing** (no extra LLM call):
  1. **Cross-module compound triggers** (`CROSS_MODULE_COMPOUND_TRIGGERS`) detect multi-domain queries (e.g., sales + weather + holidays for tomorrow's prep).
  2. **Pattern & keyword scoring** (`MODULE_INTENT_RULES`) scores `products`, `orders`, `tables`, `inventory`, `knowledge`, `external`, and `sales`.
  3. **Multi-turn context inheritance** (`FOLLOW_UP_PATTERNS`) inherits the previous user turn's matched module(s) for follow-ups like `"What about yesterday?"`.
  4. **Fallback**: General queries with no specific match default to `['sales', 'tables']` (only verified against registered modules).

---

## 5. Modular AI Tool Registry

Implemented in `src/modules/ai/registry/ai-module.registry.ts` (`AIModuleRegistry` / `createDefaultAIModuleRegistry`) and `src/modules/ai/modules/*`:

| Module | File | Available Tools |
|---|---|---|
| `products` | `src/modules/ai/modules/products/products.module.ts` | `listProducts`, `createProduct`, `updateProduct` (supports `name`, `description`, `category`, `counter`, `price`, `stock_quantity`, `stock_delta`, `buffer_quantity`, `status`, `is_active` + auto-status calculation), `deleteProduct`, `listCategories`, `createCategory`, `deleteCategory` |
| `orders` | `src/modules/ai/modules/orders/orders.module.ts` | `listOrders`, `getOrderStatus` |
| `inventory` | `src/modules/ai/modules/inventory/inventory.module.ts` | `getInventorySummary`, `listLowStockIngredients`, `updateIngredientStock` |
| `tables` | `src/modules/ai/modules/tables/tables.module.ts` | `getTableOccupancy`, `getTableTurnover`, `getAverageTableTurnTime`, `getTableUtilization`, `getTableUsageByHour`, `getTablePerformance`, `getTopTablesByRevenue`, `getBottomTablesByRevenue`, `getTableCapacityPerformance`, `getRevenuePerTableHour` |
| `sales` | `src/modules/ai/modules/sales/sales.module.ts` | `getSalesSummary`, `getSalesTrend`, `getHourlySales`, `getTopProducts`, `getBottomProducts`, `getCategoryPerformance`, `getAverageOrderValue`, `getCancellationRate`, `comparePeriods` |
| `knowledge` | `src/modules/ai/modules/knowledge/knowledge.module.ts` | `searchRestaurantKnowledge` |
| `external` | `src/modules/ai/modules/external/external.module.ts` | `getHolidays`, `getWeather` |

### Product Lookup & Fuzzy Matching
`ProductsService.findProduct` (`src/modules/products/products.service.ts`) resolves targets in three stages:
1. Exact UUID match or case-insensitive exact name match.
2. Substring `ILIKE %name%` match ordered by shortest name.
3. Token-based fuzzy match (`name ILIKE` per token with minor trailing character tolerance) for minor spelling variations.

---

## 6. LangGraph.js Orchestration & SSE Events

Implemented in `src/modules/ai/graph/analyst-graph.ts` (`createAnalystGraph`) using `@langchain/langgraph` (`StateGraph`, `Annotation`, `START`, `END`) and invoked from `AIAnalystService.processChatStream` (`src/modules/ai/ai-analyst.service.ts`):

- **Typed Graph State (`AnalystGraphAnnotation`)**:
  Tracks `contents`, `pendingToolCalls`, `executedToolCalls`, `seenToolSignatures`, `pendingConfirmations`, `finalAnswer`, `iterations`, `totalInputTokens`, and `totalOutputTokens`.
- **Graph Nodes**:
  - `agent`: Calls Gemini (`fetchGeminiWithRetry` with 3x retry on `429`/`503`), records token usage, filters out repeated tool calls via `seenToolSignatures`, and either queues fresh `pendingToolCalls` or sets `finalAnswer`.
  - `tools`: Executes `pendingToolCalls` concurrently (`Promise.all` with `4500ms` per-tool timeout) via `AIModuleRegistry.executeTool`, emits `step` and `confirmation` SSE events in real time, and appends `functionResponse` parts to `contents`.
  - `synthesize`: Runs when tools executed without a final text answer (e.g., repeated tool-call guard or max iterations reached), returning either the confirmation prompt or a concise Gemini summary.
- **Conditional Routing (`shouldContinue`)**:
  - `START` → `agent`
  - `agent` → `tools` (when `pendingToolCalls.length > 0 && iterations < maxIterations`), `synthesize` (when `!finalAnswer && executedToolCalls.length > 0`), or `END`
  - `tools` → `agent`
  - `synthesize` → `END`
- **SSE Event Types emitted to client**:
  - `step`: `{ id, label, status: 'running' | 'completed' | 'error', detail? }`
  - `confirmation`: `{ data }` (pending action card payload)
  - `token`: `{ text }` (progressive response text streaming)
  - `ui_blocks`: `{ blocks: AIUIBlock[] }` (structured KPI/table/chart blocks)
  - `error`: `{ code, message }`
  - `done`: `{ payload }`

### What Was Edited for LangGraph.js Migration
1. **`package.json`**: Installed `@langchain/langgraph` (`^1.7.6`) and `@langchain/core` (`^1.5.1`).
2. **`src/modules/ai/graph/analyst-graph.ts`** *(new)*: Defined `AnalystGraphAnnotation`, `fetchGeminiWithRetry`, `agentNode`, `toolsNode`, `synthesizeNode`, `shouldContinue`, and `createAnalystGraph`.
3. **`src/modules/ai/ai-analyst.service.ts`**: Replaced the custom `while (iterations < maxIterations)` loop and inline fallback synthesis block with `createAnalystGraph(...).invoke(...)`, preserving all SSE events, token accounting, DB persistence, and UI block generation.

---

## 7. Human-in-the-Loop Confirmation Workflow

Implemented in `src/modules/ai/security/ai-confirmation.service.ts` (`AIConfirmationService`) and `src/app/api/ai/confirm/route.ts`:

1. Mutating tools (`createProduct`, `updateProduct`, `deleteProduct`, `createCategory`, `deleteCategory`, `updateIngredientStock`) **never mutate the database directly** during chat.
2. Instead, they insert a `PENDING` record into `ai_pending_actions` with `args_json`, `preview_json` (field diffs / consequence warning), and an expiration timestamp, returning `{ confirmation_required: true, action_id, action_type, preview }`.
3. The frontend renders `ActionConfirmationCard` (`src/components/ai/ActionConfirmationCard.tsx`) with **Confirm** / **Cancel** buttons.
4. Clicking Confirm/Cancel calls `POST /api/ai/confirm`:
   - `claimPendingAction` atomically claims `PENDING` rows (preventing double-execution or expired actions).
   - `assertToolAuthorized` re-validates subscription and RBAC immediately before execution.
   - Executes the service mutation (`ProductsService`, `createCategory`/`deleteCategory`, or `updateIngredientStock`) and records `EXECUTED` or `FAILED` via `markResult`.

---

## 8. Structured UI Blocks & Frontend Components

- **UI Block Builder (`src/modules/ai/ui/ai-ui-builder.ts`)**:
  `buildUIBlocksFromToolCalls` transforms verified tool outputs into typed `AIUIBlock` objects (`kpi_grid`, `table`, `chart`), including sales summaries, top/bottom products, category performance, menu products, low-stock ingredients, and orders.
- **Frontend Components (`src/components/ai/`)**:
  - `AIAnalystWidget.tsx`: Floating hover trigger + expandable chat panel (anchored bottom-right at `20px`, expanding smoothly to `calc(100vw - 240px)` × `calc(100vh - 40px)` next to the sidebar), centered empty state, rounded `@ Qdine` composer, selectable text, and SSE stream consumer.
  - `AgentTimeline.tsx`: Compact collapsible step timeline (`Working on it` / `Done` / `Completed with issues`, `x/y` progress, `Ready` / `Now` / `Failed` status labels).
  - `StructuredResponseRenderer.tsx`: Renders KPI grids, `DynamicDataTable` (sortable, filterable, paginated), and `AIAnalyticsChart` (bar/line charts).
  - `ActionConfirmationCard.tsx`: Interactive diff/warning card for pending CREATE / UPDATE / DELETE confirmations.

