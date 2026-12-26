import 'dotenv/config';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { ChatMessage, DietType, EvalSummary, UserProfile } from './src/shared/types';
import { getContextualSuggestions } from './src/server/domain/commerce';
import {
  execAddToCart,
  execCancelOrder,
  execClearCart,
  execPlaceOrder,
  execPreviewOrder,
  execSearchRestaurants,
  execUpdateCartItem,
  execViewCart,
  listMenuWithSafety,
} from './src/server/domain/mcpTools';
import { normalizeAllergenList } from './src/server/domain/guardrails';
import { DATA_DIR, store, verifyPassword } from './src/server/domain/store';
import { runGenieTurn } from './src/server/genieAgent';
import { extractBearerToken, handleMcpRequest } from './src/server/mcpServer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const app = express();
app.set('trust proxy', 1);

// Basic JSON parser with safe size limit
app.use(express.json({ limit: '1mb' }));

// CORS for remote MCP clients (Bearer-token authenticated, no cookies)
app.use(
  '/mcp',
  cors({
    origin: true,
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Mcp-Session-Id', 'Last-Event-ID'],
    exposedHeaders: ['Mcp-Session-Id'],
  })
);

interface AuthedRequest extends Request {
  user?: UserProfile;
  bearerToken?: string;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req) || (typeof req.query.token === 'string' ? req.query.token : undefined);
  const user = store.verifyBearerToken(token);
  if (!user) {
    res.status(401).json({
      error: 'Unauthorized',
      message: 'Please sign in or pass a valid Authorization: Bearer <token> header.',
    });
    return;
  }
  req.user = user;
  req.bearerToken = token;
  next();
}

// ============================================================
// 1. Remote Streamable HTTP MCP Endpoint (Required Contract)
// ============================================================
app.all('/mcp', async (req: Request, res: Response) => {
  await handleMcpRequest(req, res);
});

// ============================================================
// 2. Automated Eval Token Minting (Exact Required Contract)
// ============================================================
const evalTokenSchema = z.object({
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).default('veg'),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(2).max(60).default('Bengaluru'),
  budget: z.number().positive().max(100000).default(500),
  name: z.string().max(60).optional(),
  address: z.string().max(240).optional(),
});

app.post('/api/eval/token', (req: Request, res: Response) => {
  const parsed = evalTokenSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile payload', details: parsed.error.flatten() });
    return;
  }
  const { diet, allergens, city, budget, name, address } = parsed.data;
  const suffix = crypto.randomUUID().slice(0, 8);
  const user = store.createUser({
    name: name || `Eval User ${suffix}`,
    email: `eval-${suffix}@twiggy.test`,
    password: crypto.randomBytes(24).toString('hex'),
    city,
    address,
    diet,
    allergens: normalizeAllergenList(allergens),
    budget,
    is_eval: true,
  });
  const token = store.issueToken(user.id, 'eval_token');
  res.status(201).json({ token, user });
});

app.get('/api/eval/results', (_req: Request, res: Response) => {
  const resultsPath = path.join(DATA_DIR, 'eval_results.json');
  if (!fs.existsSync(resultsPath)) {
    res.json({ available: false, summary: null });
    return;
  }
  try {
    const summary = JSON.parse(fs.readFileSync(resultsPath, 'utf8')) as EvalSummary;
    res.json({ available: true, summary });
  } catch {
    res.json({ available: false, summary: null });
  }
});

// ============================================================
// 3. Health Check
// ============================================================
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    restaurants: store.restaurants.length,
    dishes: store.dishes.length,
    mcp_endpoint: '/mcp',
    ai_configured: Boolean(process.env.GEMINI_API_KEY),
  });
});

// ============================================================
// 4. Authentication & User Profile (M1)
// ============================================================
const registerSchema = z.object({
  name: z.string().min(1).max(80),
  email: z.string().email().max(120),
  password: z.string().min(6).max(128),
  city: z.string().min(2).max(60).default('Bengaluru'),
  address: z.string().max(240).optional(),
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).default('veg'),
  allergens: z.array(z.string()).default([]),
  budget: z.number().positive().max(50000).default(500),
});

app.post('/api/auth/register', (req: Request, res: Response) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all required fields correctly.', details: parsed.error.flatten() });
    return;
  }
  if (store.findUserByEmail(parsed.data.email)) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }
  const user = store.createUser(parsed.data);
  const token = store.issueToken(user.id, 'web_register');
  res.status(201).json({ token, user });
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email and password are required.' });
    return;
  }
  const stored = store.findUserByEmail(parsed.data.email);
  if (!stored || !verifyPassword(parsed.data.password, stored.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  const user = store.getUserById(stored.id)!;
  const token = store.issueToken(user.id, 'web_login');
  res.json({ token, user });
});

app.post('/api/auth/demo', (req: Request, res: Response) => {
  const raw = String(req.body?.persona ?? 'priya');
  const persona: 'priya' | 'meera' | 'arjun' =
    raw === 'meera' || raw === 'arjun' ? raw : 'priya';
  const session = store.authenticateDemoPersona(persona);
  res.json(session);
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res: Response) => {
  if (req.bearerToken) {
    store.revokeToken(req.bearerToken);
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ user: req.user, cart: store.getCart(req.user!.id) });
});

const profilePatchSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  city: z.string().min(2).max(60).optional(),
  address: z.string().min(3).max(240).optional(),
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().positive().max(50000).optional(),
  language_preference: z.enum(['en', 'hinglish']).optional(),
});

app.patch('/api/profile', requireAuth, (req: AuthedRequest, res: Response) => {
  const parsed = profilePatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile update', details: parsed.error.flatten() });
    return;
  }
  const updated = store.updateUserProfile(req.user!.id, parsed.data);
  if (!updated) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json({ user: updated });
});

app.post('/api/auth/token/mint', requireAuth, (req: AuthedRequest, res: Response) => {
  const token = store.issueToken(req.user!.id, 'mcp_personal_token');
  res.json({ token, mcp_url: `${req.protocol}://${req.get('host')}/mcp` });
});

// ============================================================
// 5. Twiggy Commerce API (M2)
// ============================================================
app.get('/api/restaurants', requireAuth, (req: AuthedRequest, res: Response) => {
  const q = req.query;
  const result = execSearchRestaurants(req.user!, {
    query: typeof q.query === 'string' ? q.query : undefined,
    city: typeof q.city === 'string' && q.city !== 'ALL' ? q.city : (q.city === 'ALL' ? undefined : req.user!.city),
    cuisine: typeof q.cuisine === 'string' && q.cuisine !== 'ALL' ? q.cuisine : undefined,
    max_price: q.max_price ? Number(q.max_price) : undefined,
    max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
    min_rating: q.min_rating ? Number(q.min_rating) : undefined,
    min_spice: q.min_spice !== undefined && q.min_spice !== '' ? Number(q.min_spice) : undefined,
    veg_only: q.veg_only === 'true',
    jain_only: q.jain_only === 'true',
    open_only: q.open_only === 'true',
    limit: q.limit ? Number(q.limit) : 120,
  });
  res.json(result.data);
});

app.get('/api/restaurants/:id/menu', requireAuth, (req: AuthedRequest, res: Response) => {
  const q = req.query;
  const result = listMenuWithSafety(req.user!, req.params.id, {
    max_price: q.max_price ? Number(q.max_price) : undefined,
    min_spice: q.min_spice !== undefined && q.min_spice !== '' ? Number(q.min_spice) : undefined,
    safe_only: q.safe_only === 'true',
    veg_only: q.veg_only === 'true',
    jain_only: q.jain_only === 'true',
  });
  if (!result.ok) {
    res.status(404).json({ error: result.error_message, code: result.error_code });
    return;
  }
  res.json({ ...result.data, injection_notices: result.injection_notices ?? [] });
});

app.get('/api/cart', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json(execViewCart(req.user!).data);
});

app.post('/api/cart/items', requireAuth, (req: AuthedRequest, res: Response) => {
  const parsed = z
    .object({
      dish_id: z.string().min(1),
      quantity: z.number().int().min(1).max(50).default(1),
      clear_if_different_restaurant: z.boolean().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid cart item payload' });
    return;
  }
  const result = execAddToCart(req.user!, parsed.data);
  if (!result.ok) {
    res.status(result.blocked_by_guardrail ? 422 : 400).json({
      error: result.error_message,
      code: result.error_code,
      blocked_by_guardrail: Boolean(result.blocked_by_guardrail),
    });
    return;
  }
  res.json(result.data);
});

app.patch('/api/cart/items/:dishId', requireAuth, (req: AuthedRequest, res: Response) => {
  const quantity = Number(req.body?.quantity);
  if (!Number.isFinite(quantity)) {
    res.status(400).json({ error: 'Numeric quantity required' });
    return;
  }
  const result = execUpdateCartItem(req.user!, { dish_id: req.params.dishId, quantity });
  if (!result.ok) {
    res.status(404).json({ error: result.error_message, code: result.error_code });
    return;
  }
  res.json(result.data);
});

app.delete('/api/cart', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json(execClearCart(req.user!).data);
});

app.post('/api/cart/preview', requireAuth, (req: AuthedRequest, res: Response) => {
  const result = execPreviewOrder(req.user!, {
    delivery_address:
      typeof req.body?.delivery_address === 'string' ? req.body.delivery_address : undefined,
  });
  if (!result.ok) {
    res.status(result.blocked_by_guardrail ? 422 : 400).json({
      error: result.error_message,
      code: result.error_code,
      blocked_by_guardrail: Boolean(result.blocked_by_guardrail),
    });
    return;
  }
  res.json({ confirmation: result.data });
});

app.post('/api/orders', requireAuth, (req: AuthedRequest, res: Response) => {
  const parsed = z
    .object({
      confirmation_id: z.string().min(1),
      high_value_confirmed: z.boolean().optional(),
      payment_method: z.string().max(40).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'confirmation_id from preview_order is required.' });
    return;
  }
  const result = execPlaceOrder(req.user!, parsed.data);
  if (!result.ok) {
    res.status(422).json({
      error: result.error_message,
      code: result.error_code,
      blocked_by_guardrail: true,
    });
    return;
  }
  res.status(201).json({ order: result.data });
});

app.get('/api/orders', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ orders: store.getUserOrders(req.user!.id) });
});

// Live SSE Order Status Push (G3)
app.get('/api/orders/stream', requireAuth, (req: AuthedRequest, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const userId = req.user!.id;
  const write = (eventName: string, payload: unknown) => {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
  };
  write('connected', { user_id: userId, at: new Date().toISOString() });

  const handler = (evt: { type: string; user_id: string; order: unknown; note: string }) => {
    if (evt.user_id === userId) {
      write(evt.type, evt);
    }
  };
  store.orderEvents.on('order', handler);

  const heartbeat = setInterval(() => {
    res.write(`: keepalive\n\n`);
  }, 15000);

  req.on('close', () => {
    clearInterval(heartbeat);
    store.orderEvents.off('order', handler);
  });
});

app.get('/api/orders/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const order = store.getOrder(req.params.id);
  if (!order || order.user_id !== req.user!.id) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }
  res.json({ order });
});

app.post('/api/orders/:id/cancel', requireAuth, (req: AuthedRequest, res: Response) => {
  const result = execCancelOrder(req.user!, {
    order_id: req.params.id,
    reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
  });
  if (!result.ok) {
    res.status(422).json({ error: result.error_message, code: result.error_code });
    return;
  }
  res.json({ order: result.data });
});

app.post('/api/orders/:id/advance', requireAuth, (req: AuthedRequest, res: Response) => {
  const order = store.getOrder(req.params.id);
  if (!order || order.user_id !== req.user!.id) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }
  const updated = store.advanceOrderOnce(order.order_id);
  res.json({ order: updated });
});

// ============================================================
// 6. Genie Conversational Agent (M4, G1, G2, G3)
// ============================================================
app.get('/api/genie/suggestions', requireAuth, (req: AuthedRequest, res: Response) => {
  const past = store.getUserOrders(req.user!.id);
  const ctx = getContextualSuggestions(req.user!.city, req.user!.diet as DietType);
  const prompts = [...ctx.prompts];
  if (past.length > 0) {
    const last = past[0];
    prompts.unshift(`Order my usual from ${last.restaurant_name}`);
  }
  res.json({ context_label: ctx.context_label, prompts: prompts.slice(0, 4) });
});

app.get('/api/genie/history', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({
    messages: store.getChatMessages(req.user!.id),
    cart: store.getCart(req.user!.id),
  });
});

app.post('/api/genie/reset', requireAuth, (req: AuthedRequest, res: Response) => {
  store.resetChatMessages(req.user!.id);
  res.json({ ok: true });
});

app.post('/api/genie/chat', requireAuth, async (req: AuthedRequest, res: Response) => {
  const parsed = z
    .object({
      message: z.string().min(1).max(1000),
      pending_confirmation_id: z.string().nullable().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Message text is required.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const send = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const user = req.user!;
  const history = store.getChatMessages(user.id);
  const userMsg: ChatMessage = {
    id: `msg_${crypto.randomUUID().slice(0, 8)}`,
    role: 'user',
    text: parsed.data.message.trim(),
    created_at: new Date().toISOString(),
  };
  store.appendChatMessage(user.id, userMsg);

  try {
    const turn = await runGenieTurn({
      user,
      userMessage: userMsg.text,
      history,
      pendingConfirmationId: parsed.data.pending_confirmation_id,
      callbacks: {
        onDelta: (text) => send('delta', { text }),
        onToolCall: (trace) => send('tool_call', trace),
        onCart: (cart) => send('cart', { cart }),
        onPreview: (preview) => send('preview', { preview }),
        onOrder: (order) => send('order', { order }),
        onDishes: (dishes) => send('dishes', { dishes }),
        onInjectionNotice: (notice) => send('injection_notice', { notice }),
      },
    });

    const assistantMsg: ChatMessage = {
      id: `msg_${crypto.randomUUID().slice(0, 8)}`,
      role: 'assistant',
      text: turn.reply_text,
      created_at: new Date().toISOString(),
      tool_calls: turn.tool_calls,
      preview: turn.preview,
      order: turn.order,
      referenced_dishes: turn.referenced_dishes,
      injection_notices: turn.injection_notices,
      clarifying: turn.clarifying,
    };
    store.appendChatMessage(user.id, assistantMsg);

    send('done', {
      message: assistantMsg,
      cart: turn.cart,
      usage: turn.usage,
      latency_ms: turn.latency_ms,
    });
  } catch (err) {
    const raw = err instanceof Error ? err.message : 'Unable to reach Genie right now.';
    const isRateLimit = /429|rate limit|quota/i.test(raw);
    const msg = isRateLimit
      ? 'Genie is temporarily busy due to a rate limit. Please wait a few seconds and try again.'
      : raw;
    send('error', { error: msg });
  } finally {
    res.end();
  }
});

// ============================================================
// 7. Group Orders Bonus (Shared link where friends add items)
// ============================================================
app.post('/api/groups', requireAuth, (req: AuthedRequest, res: Response) => {
  const restId = String(req.body?.restaurant_id || '').toUpperCase();
  const rest = store.restaurantsById.get(restId);
  if (!rest || !rest.is_open) {
    res.status(400).json({ error: 'Select an open restaurant to start a group order.' });
    return;
  }
  const group = store.createGroupOrder(req.user!, rest);
  res.status(201).json({ group });
});

app.get('/api/groups/:code', (req: Request, res: Response) => {
  const group = store.getGroupOrder(req.params.code);
  if (!group) {
    res.status(404).json({ error: 'Group order not found.' });
    return;
  }
  const rDishes = (store.dishesByRestaurant.get(group.restaurant_id) ?? []).slice(0, 25);
  res.json({ group, dishes: rDishes });
});

app.post('/api/groups/:code/items', (req: Request, res: Response) => {
  const parsed = z
    .object({
      participant_name: z.string().min(1).max(40),
      dish_id: z.string().min(1),
      quantity: z.number().int().min(1).max(20).default(1),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Name, dish, and quantity are required.' });
    return;
  }
  const group = store.getGroupOrder(req.params.code);
  if (!group || group.status !== 'open') {
    res.status(404).json({ error: 'Group order is closed or missing.' });
    return;
  }
  const dish = store.dishesById.get(parsed.data.dish_id.toUpperCase());
  if (!dish || dish.restaurant_id !== group.restaurant_id) {
    res.status(400).json({ error: 'Dish does not belong to this group restaurant.' });
    return;
  }
  const updated = store.addGroupItem(group.code, parsed.data.participant_name, {
    dish_id: dish.id,
    dish_name: dish.name,
    restaurant_id: group.restaurant_id,
    restaurant_name: group.restaurant_name,
    unit_price: dish.price,
    quantity: parsed.data.quantity,
    line_total: dish.price * parsed.data.quantity,
    veg_type: dish.veg_type,
    jain_friendly: dish.jain_friendly,
    spice_level: dish.spice_level,
    allergens: dish.allergens,
    prep_minutes: dish.prep_minutes,
  });
  res.json({ group: updated });
});

app.post('/api/groups/:code/checkout', requireAuth, (req: AuthedRequest, res: Response) => {
  const group = store.getGroupOrder(req.params.code);
  if (!group || group.host_user_id !== req.user!.id) {
    res.status(403).json({ error: 'Only the group host can pull items into their cart.' });
    return;
  }
  store.clearCart(req.user!.id);
  const blocked: string[] = [];
  for (const item of group.items) {
    const added = execAddToCart(req.user!, { dish_id: item.dish_id, quantity: item.quantity });
    if (!added.ok) {
      blocked.push(`${item.dish_name} (${added.error_code})`);
    }
  }
  store.markGroupCheckedOut(group.code);
  res.json({ cart: store.getCart(req.user!.id), blocked });
});

// ============================================================
// 8. Vite Middleware (Dev) or Static Assets (Prod)
// ============================================================
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, '.');
    const staticRoot = fs.existsSync(path.join(distDir, 'index.html'))
      ? distDir
      : path.resolve(process.cwd(), 'dist');
    app.use(express.static(staticRoot));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(staticRoot, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Twiggy & Genie server running on http://localhost:${PORT} (MCP at /mcp)`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
