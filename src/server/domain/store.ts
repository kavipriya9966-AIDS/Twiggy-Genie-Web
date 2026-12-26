import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  Cart,
  CartItem,
  ChatMessage,
  DietType,
  Dish,
  GroupOrder,
  Order,
  OrderConfirmation,
  OrderStatus,
  Restaurant,
  UserProfile,
} from '../../shared/types';
import { calculateCartTotals, getNextOrderStatus } from './commerce';
import { computeEta, getCityCenter, getDefaultAddress } from './eta';
import { normalizeAllergenList } from './guardrails';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveDataDir(): string {
  const candidates = [
    path.resolve(process.cwd(), 'data'),
    path.resolve(__dirname, '../../../data'),
    path.resolve(__dirname, '../../data'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'restaurants.json'))) {
      return dir;
    }
  }
  return path.resolve(process.cwd(), 'data');
}

export const DATA_DIR = resolveDataDir();
const STATE_FILE = path.join(DATA_DIR, 'state.json');

interface StoredUser extends UserProfile {
  password_hash: string;
}

interface StoredToken {
  user_id: string;
  created_at: string;
  label?: string;
}

interface PersistedState {
  users: Record<string, StoredUser>;
  tokens: Record<string, StoredToken>; // key = sha256(rawToken)
  carts: Record<string, Cart>;
  confirmations: Record<string, OrderConfirmation>;
  orders: Record<string, Order>;
  messages: Record<string, ChatMessage[]>;
  groups: Record<string, GroupOrder>;
  order_seq: number;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(keyHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function sanitizeUser(u: StoredUser): UserProfile {
  const { password_hash: _pw, ...pub } = u;
  return pub;
}

export interface OrderStreamEvent {
  type: 'order:updated' | 'order:created';
  user_id: string;
  order: Order;
  note: string;
}

class TwiggyStore {
  public readonly restaurants: Restaurant[] = [];
  public readonly restaurantsById = new Map<string, Restaurant>();
  public readonly dishes: Dish[] = [];
  public readonly dishesById = new Map<string, Dish>();
  public readonly dishesByRestaurant = new Map<string, Dish[]>();
  public readonly orderEvents = new EventEmitter();

  private state: PersistedState;
  private saveTimer: NodeJS.Timeout | null = null;
  private activeSimulators = new Map<string, NodeJS.Timeout[]>();

  constructor() {
    this.orderEvents.setMaxListeners(100);
    this.restaurants = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, 'restaurants.json'), 'utf8')
    ) as Restaurant[];
    this.dishes = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, 'dishes.json'), 'utf8')
    ) as Dish[];

    for (const r of this.restaurants) {
      this.restaurantsById.set(r.id, r);
      this.dishesByRestaurant.set(r.id, []);
    }
    for (const d of this.dishes) {
      this.dishesById.set(d.id, d);
      const list = this.dishesByRestaurant.get(d.restaurant_id);
      if (list) list.push(d);
    }

    this.state = this.loadState();
    this.ensureSeedPersonas();
  }

  private createEmptyState(): PersistedState {
    return {
      users: {},
      tokens: {},
      carts: {},
      confirmations: {},
      orders: {},
      messages: {},
      groups: {},
      order_seq: 1001,
    };
  }

  private loadState(): PersistedState {
    try {
      if (fs.existsSync(STATE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as Partial<PersistedState>;
        return {
          ...this.createEmptyState(),
          ...parsed,
        };
      }
    } catch {
      // Corrupt state falls back to clean seeded state
    }
    return this.createEmptyState();
  }

  public persistNow(): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmp = `${STATE_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tmp, STATE_FILE);
    } catch {
      // Keep running in memory if FS is temporarily read-only
    }
  }

  private schedulePersist(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.persistNow();
    }, 150);
  }

  private ensureSeedPersonas(): void {
    const personas: Array<{
      id: string;
      name: string;
      email: string;
      city: string;
      diet: DietType;
      allergens: string[];
      budget: number;
      address: string;
    }> = [
      {
        id: 'user_demo_priya',
        name: 'Priya Nair',
        email: 'priya@twiggy.demo',
        city: 'Bengaluru',
        diet: 'veg',
        allergens: ['peanut'],
        budget: 500,
        address: '12th Main, Indiranagar, Bengaluru 560038',
      },
      {
        id: 'user_demo_meera',
        name: 'Meera Shah',
        email: 'meera@twiggy.demo',
        city: 'Delhi',
        diet: 'jain',
        allergens: ['gluten'],
        budget: 450,
        address: 'Khan Market, New Delhi 110003',
      },
      {
        id: 'user_demo_arjun',
        name: 'Arjun Rao',
        email: 'arjun@twiggy.demo',
        city: 'Mumbai',
        diet: 'nonveg',
        allergens: ['shellfish'],
        budget: 700,
        address: 'Pali Hill, Bandra West, Mumbai 400050',
      },
    ];

    // Synthetic sandbox demo password (override via DEMO_USER_PASSWORD env var)
    const demoPassword = process.env.DEMO_USER_PASSWORD || 'TwiggyDemo2026!';
    let changed = false;
    for (const p of personas) {
      if (!this.state.users[p.id]) {
        const coords = getCityCenter(p.city);
        this.state.users[p.id] = {
          ...p,
          lat: coords.lat,
          lng: coords.lng,
          language_preference: 'en',
          created_at: new Date().toISOString(),
          password_hash: hashPassword(demoPassword),
        };
        changed = true;
      }
    }

    // Seed one past delivered order for Priya so G2 preference memory ("your usual") works immediately
    const priyaOrders = this.getUserOrders('user_demo_priya');
    if (priyaOrders.length === 0) {
      const rest = this.restaurantsById.get('R001');
      const dish = this.dishesById.get('D0001'); // Mysore Masala Dosa (veg, no allergens)
      if (rest && dish) {
        const pastTime = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
        const orderId = 'ORD-1000';
        const items: CartItem[] = [
          {
            dish_id: dish.id,
            dish_name: dish.name,
            restaurant_id: rest.id,
            restaurant_name: rest.name,
            unit_price: dish.price,
            quantity: 1,
            line_total: dish.price,
            veg_type: dish.veg_type,
            jain_friendly: dish.jain_friendly,
            spice_level: dish.spice_level,
            allergens: dish.allergens,
            prep_minutes: dish.prep_minutes,
          },
        ];
        const totals = calculateCartTotals(items, 14);
        this.state.orders[orderId] = {
          order_id: orderId,
          user_id: 'user_demo_priya',
          restaurant_id: rest.id,
          restaurant_name: rest.name,
          delivery_address: '12th Main, Indiranagar, Bengaluru 560038',
          items,
          ...totals,
          status: 'DELIVERED',
          history: [
            { status: 'PLACED', at: pastTime, note: 'Order placed via Twiggy.' },
            { status: 'ACCEPTED', at: pastTime, note: `${rest.name} accepted your order.` },
            { status: 'PREPARING', at: pastTime, note: 'Kitchen preparing fresh dishes.' },
            { status: 'OUT_FOR_DELIVERY', at: pastTime, note: 'Rider picked up your order.' },
            { status: 'DELIVERED', at: pastTime, note: 'Delivered safely at doorstep.' },
          ],
          created_at: pastTime,
          updated_at: pastTime,
          confirmation_id: 'CONF-SEED-001',
          payment_method: 'UPI (Demo)',
        };
        changed = true;
      }
    }

    if (changed) {
      this.persistNow();
    }
  }

  // --- Auth & Users ---
  public findUserByEmail(email: string): StoredUser | undefined {
    const target = email.trim().toLowerCase();
    return Object.values(this.state.users).find((u) => u.email.toLowerCase() === target);
  }

  public getUserById(userId: string): UserProfile | undefined {
    const u = this.state.users[userId];
    return u ? sanitizeUser(u) : undefined;
  }

  public createUser(params: {
    name: string;
    email: string;
    password: string;
    city: string;
    address?: string;
    diet?: DietType;
    allergens?: string[];
    budget?: number;
    is_eval?: boolean;
  }): UserProfile {
    const city = params.city || 'Bengaluru';
    const coords = getCityCenter(city);
    const id = `user_${crypto.randomUUID().slice(0, 12)}`;
    const user: StoredUser = {
      id,
      name: params.name.trim() || 'Twiggy Diner',
      email: params.email.trim().toLowerCase(),
      city,
      address: params.address?.trim() || getDefaultAddress(city),
      lat: coords.lat,
      lng: coords.lng,
      diet: params.diet ?? 'veg',
      allergens: normalizeAllergenList(params.allergens ?? []),
      budget: typeof params.budget === 'number' && params.budget > 0 ? Math.round(params.budget) : 500,
      language_preference: 'en',
      created_at: new Date().toISOString(),
      is_eval: Boolean(params.is_eval),
      password_hash: hashPassword(params.password),
    };
    this.state.users[id] = user;
    this.schedulePersist();
    return sanitizeUser(user);
  }

  public updateUserProfile(
    userId: string,
    patch: Partial<
      Pick<
        UserProfile,
        'name' | 'city' | 'address' | 'lat' | 'lng' | 'diet' | 'allergens' | 'budget' | 'language_preference'
      >
    >
  ): UserProfile | undefined {
    const user = this.state.users[userId];
    if (!user) return undefined;
    if (patch.name !== undefined && patch.name.trim()) {
      user.name = patch.name.trim().slice(0, 80);
    }
    if (patch.city !== undefined && patch.city.trim()) {
      user.city = patch.city.trim();
      if (patch.lat === undefined || patch.lng === undefined) {
        const c = getCityCenter(user.city);
        user.lat = c.lat;
        user.lng = c.lng;
      }
      if (patch.address === undefined) {
        user.address = getDefaultAddress(user.city);
      }
    }
    if (patch.address !== undefined && patch.address.trim()) {
      user.address = patch.address.trim().slice(0, 240);
    }
    if (typeof patch.lat === 'number' && Number.isFinite(patch.lat)) user.lat = patch.lat;
    if (typeof patch.lng === 'number' && Number.isFinite(patch.lng)) user.lng = patch.lng;
    if (patch.diet && ['veg', 'jain', 'eggetarian', 'nonveg'].includes(patch.diet)) {
      user.diet = patch.diet;
    }
    if (Array.isArray(patch.allergens)) {
      user.allergens = normalizeAllergenList(patch.allergens);
    }
    if (typeof patch.budget === 'number' && Number.isFinite(patch.budget) && patch.budget > 0) {
      user.budget = Math.min(Math.round(patch.budget), 50000);
    }
    if (patch.language_preference === 'en' || patch.language_preference === 'hinglish') {
      user.language_preference = patch.language_preference;
    }
    this.schedulePersist();
    return sanitizeUser(user);
  }

  public issueToken(userId: string, label?: string): string {
    const rawToken = `twg_${crypto.randomBytes(24).toString('hex')}`;
    const digest = hashToken(rawToken);
    this.state.tokens[digest] = {
      user_id: userId,
      created_at: new Date().toISOString(),
      label,
    };
    this.schedulePersist();
    return rawToken;
  }

  public verifyBearerToken(rawToken: string | undefined): UserProfile | undefined {
    if (!rawToken || rawToken.length < 10) return undefined;
    const digest = hashToken(rawToken.trim());
    const entry = this.state.tokens[digest];
    if (!entry) return undefined;
    return this.getUserById(entry.user_id);
  }

  public revokeToken(rawToken: string): void {
    const digest = hashToken(rawToken.trim());
    if (this.state.tokens[digest]) {
      delete this.state.tokens[digest];
      this.schedulePersist();
    }
  }

  public authenticateDemoPersona(personaKey: 'priya' | 'meera' | 'arjun' = 'priya'): {
    token: string;
    user: UserProfile;
  } {
    const idMap = {
      priya: 'user_demo_priya',
      meera: 'user_demo_meera',
      arjun: 'user_demo_arjun',
    };
    const userId = idMap[personaKey] ?? 'user_demo_priya';
    const user = this.getUserById(userId)!;
    const token = this.issueToken(user.id, `demo_${personaKey}`);
    return { token, user };
  }

  // --- Carts ---
  public getCart(userId: string): Cart {
    const existing = this.state.carts[userId];
    if (existing) {
      return this.recomputeCart(userId, existing);
    }
    const empty: Cart = {
      user_id: userId,
      restaurant_id: null,
      restaurant_name: null,
      items: [],
      subtotal: 0,
      delivery_fee: 0,
      taxes: 0,
      total: 0,
      eta_minutes: 0,
      updated_at: new Date().toISOString(),
    };
    this.state.carts[userId] = empty;
    return empty;
  }

  private recomputeCart(userId: string, cart: Cart): Cart {
    const user = this.getUserById(userId);
    const rest = cart.restaurant_id ? this.restaurantsById.get(cart.restaurant_id) : undefined;
    const baseTravel =
      rest && user ? computeEta(rest, 0, { lat: user.lat, lng: user.lng }).travel_minutes : 14;
    const normalizedItems = cart.items.map((item) => ({
      ...item,
      line_total: item.unit_price * item.quantity,
    }));
    const totals = calculateCartTotals(normalizedItems, baseTravel);
    const updated: Cart = {
      ...cart,
      restaurant_id: normalizedItems.length > 0 ? cart.restaurant_id : null,
      restaurant_name: normalizedItems.length > 0 ? cart.restaurant_name : null,
      items: normalizedItems,
      ...totals,
      updated_at: new Date().toISOString(),
    };
    this.state.carts[userId] = updated;
    return updated;
  }

  public saveCart(userId: string, cart: Cart): Cart {
    const saved = this.recomputeCart(userId, cart);
    this.schedulePersist();
    return saved;
  }

  public clearCart(userId: string): Cart {
    const cleared: Cart = {
      user_id: userId,
      restaurant_id: null,
      restaurant_name: null,
      items: [],
      subtotal: 0,
      delivery_fee: 0,
      taxes: 0,
      total: 0,
      eta_minutes: 0,
      updated_at: new Date().toISOString(),
    };
    this.state.carts[userId] = cleared;
    this.schedulePersist();
    return cleared;
  }

  // --- Confirmations ---
  public saveConfirmation(conf: OrderConfirmation): void {
    this.state.confirmations[conf.confirmation_id] = conf;
    this.schedulePersist();
  }

  public getConfirmation(confirmationId: string): OrderConfirmation | undefined {
    return this.state.confirmations[confirmationId];
  }

  public consumeConfirmation(confirmationId: string): void {
    const conf = this.state.confirmations[confirmationId];
    if (conf) {
      conf.consumed = true;
      this.schedulePersist();
    }
  }

  // --- Orders & Lifecycle Simulator ---
  public createOrder(order: Order, autoSimulate = true): Order {
    this.state.orders[order.order_id] = order;
    this.schedulePersist();
    this.orderEvents.emit('order', {
      type: 'order:created',
      user_id: order.user_id,
      order,
      note: order.history[0]?.note ?? 'Order placed.',
    } satisfies OrderStreamEvent);
    if (autoSimulate) {
      this.startOrderSimulator(order.order_id);
    }
    return order;
  }

  public nextOrderId(): string {
    const id = `ORD-${this.state.order_seq}`;
    this.state.order_seq += 1;
    this.schedulePersist();
    return id;
  }

  public getOrder(orderId: string): Order | undefined {
    return this.state.orders[orderId];
  }

  public getUserOrders(userId: string): Order[] {
    return Object.values(this.state.orders)
      .filter((o) => o.user_id === userId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }

  public transitionOrder(orderId: string, nextStatus: OrderStatus, note: string): Order | undefined {
    const order = this.state.orders[orderId];
    if (!order) return undefined;
    if (order.status === 'CANCELLED' || order.status === 'DELIVERED') {
      return order;
    }
    const at = new Date().toISOString();
    order.status = nextStatus;
    order.updated_at = at;
    order.history.push({ status: nextStatus, at, note });
    this.schedulePersist();

    if (nextStatus === 'CANCELLED' || nextStatus === 'DELIVERED') {
      this.stopOrderSimulator(orderId);
    }

    this.orderEvents.emit('order', {
      type: 'order:updated',
      user_id: order.user_id,
      order: structuredClone(order),
      note,
    } satisfies OrderStreamEvent);

    // Push live status update into the user's Genie chat log
    if (nextStatus !== 'PLACED') {
      this.appendChatMessage(order.user_id, {
        id: `evt_${crypto.randomUUID().slice(0, 8)}`,
        role: 'system_event',
        text: `${order.order_id} (${order.restaurant_name}) → ${nextStatus.replaceAll('_', ' ')}: ${note}`,
        created_at: at,
        meta: { order_id: order.order_id, status: nextStatus },
      });
    }

    return order;
  }

  public advanceOrderOnce(orderId: string): Order | undefined {
    const order = this.state.orders[orderId];
    if (!order) return undefined;
    const next = getNextOrderStatus(order.status);
    if (!next) return order;
    const notes: Record<OrderStatus, string> = {
      PLACED: 'Order placed.',
      ACCEPTED: `${order.restaurant_name} accepted your order.`,
      PREPARING: 'Chef started preparing your meal.',
      OUT_FOR_DELIVERY: 'Delivery partner is on the way.',
      DELIVERED: 'Delivered safely. Enjoy your meal!',
      CANCELLED: 'Order cancelled.',
    };
    return this.transitionOrder(orderId, next, notes[next]);
  }

  private startOrderSimulator(orderId: string): void {
    this.stopOrderSimulator(orderId);
    const steps: Array<{ delayMs: number; status: OrderStatus; note: string }> = [
      { delayMs: 8000, status: 'ACCEPTED', note: 'Restaurant confirmed and accepted your order.' },
      { delayMs: 18000, status: 'PREPARING', note: 'Kitchen is freshly preparing your dishes.' },
      { delayMs: 30000, status: 'OUT_FOR_DELIVERY', note: 'Rider picked up the order and is heading to you.' },
      { delayMs: 44000, status: 'DELIVERED', note: 'Order delivered at your doorstep.' },
    ];
    const timers: NodeJS.Timeout[] = [];
    for (const step of steps) {
      const t = setTimeout(() => {
        const current = this.getOrder(orderId);
        if (!current || current.status === 'CANCELLED' || current.status === 'DELIVERED') return;
        // Only advance forward if not already past this stage
        const orderRank = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
        if (orderRank.indexOf(step.status) > orderRank.indexOf(current.status)) {
          this.transitionOrder(orderId, step.status, step.note);
        }
      }, step.delayMs);
      t.unref?.();
      timers.push(t);
    }
    this.activeSimulators.set(orderId, timers);
  }

  private stopOrderSimulator(orderId: string): void {
    const timers = this.activeSimulators.get(orderId);
    if (timers) {
      for (const t of timers) clearTimeout(t);
      this.activeSimulators.delete(orderId);
    }
  }

  // --- Chat History ---
  public getChatMessages(userId: string): ChatMessage[] {
    return this.state.messages[userId] ?? [];
  }

  public appendChatMessage(userId: string, msg: ChatMessage): void {
    if (!this.state.messages[userId]) {
      this.state.messages[userId] = [];
    }
    this.state.messages[userId].push(msg);
    if (this.state.messages[userId].length > 80) {
      this.state.messages[userId] = this.state.messages[userId].slice(-80);
    }
    this.schedulePersist();
  }

  public resetChatMessages(userId: string): void {
    this.state.messages[userId] = [];
    this.schedulePersist();
  }

  // --- Group Orders (Bonus) ---
  public createGroupOrder(host: UserProfile, restaurant: Restaurant): GroupOrder {
    const code = crypto.randomBytes(3).toString('hex').toUpperCase();
    const group: GroupOrder = {
      code,
      host_user_id: host.id,
      host_name: host.name,
      restaurant_id: restaurant.id,
      restaurant_name: restaurant.name,
      city: restaurant.city,
      items: [],
      participants: [{ name: host.name, joined_at: new Date().toISOString() }],
      subtotal: 0,
      created_at: new Date().toISOString(),
      status: 'open',
    };
    this.state.groups[code] = group;
    this.schedulePersist();
    return group;
  }

  public getGroupOrder(code: string): GroupOrder | undefined {
    return this.state.groups[code.toUpperCase()];
  }

  public addGroupItem(code: string, participantName: string, item: CartItem): GroupOrder | undefined {
    const group = this.state.groups[code.toUpperCase()];
    if (!group || group.status !== 'open') return undefined;
    const cleanName = participantName.trim().slice(0, 40) || 'Friend';
    if (!group.participants.some((p) => p.name.toLowerCase() === cleanName.toLowerCase())) {
      group.participants.push({ name: cleanName, joined_at: new Date().toISOString() });
    }
    group.items.push({ ...item, added_by: cleanName });
    group.subtotal = group.items.reduce((sum, i) => sum + i.line_total, 0);
    this.schedulePersist();
    return group;
  }

  public markGroupCheckedOut(code: string): GroupOrder | undefined {
    const group = this.state.groups[code.toUpperCase()];
    if (!group) return undefined;
    group.status = 'checked_out';
    this.schedulePersist();
    return group;
  }
}

export const store = new TwiggyStore();
