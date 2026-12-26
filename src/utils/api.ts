import type {
  Cart,
  ChatDishPreview,
  ChatMessage,
  DietType,
  DishWithSafety,
  EvalSummary,
  GroupOrder,
  Order,
  OrderConfirmation,
  RestaurantView,
  ToolCallTrace,
  UserProfile,
} from '../shared/types';

export interface AuthSession {
  token: string;
  user: UserProfile;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  blockedByGuardrail?: boolean;
  constructor(message: string, status: number, code?: string, blockedByGuardrail?: boolean) {
    super(message);
    this.status = status;
    this.code = code;
    this.blockedByGuardrail = blockedByGuardrail;
  }
}

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      data.error || data.message || `Request failed (${res.status})`,
      res.status,
      data.code,
      Boolean(data.blocked_by_guardrail)
    );
  }
  return data as T;
}

export const api = {
  demoLogin: (persona: 'priya' | 'meera' | 'arjun' = 'priya') =>
    apiFetch<AuthSession>('/api/auth/demo', {
      method: 'POST',
      body: JSON.stringify({ persona }),
    }),

  register: (payload: {
    name: string;
    email: string;
    password: string;
    city: string;
    address?: string;
    diet: DietType;
    allergens: string[];
    budget: number;
  }) =>
    apiFetch<AuthSession>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (email: string, password: string) =>
    apiFetch<AuthSession>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  updateProfile: (
    token: string,
    patch: Partial<
      Pick<UserProfile, 'name' | 'city' | 'address' | 'diet' | 'allergens' | 'budget' | 'language_preference'>
    >
  ) =>
    apiFetch<{ user: UserProfile }>(
      '/api/profile',
      { method: 'PATCH', body: JSON.stringify(patch) },
      token
    ),

  mintEvalToken: (payload: { diet: DietType; allergens: string[]; city: string; budget: number }) =>
    apiFetch<{ token: string; user: UserProfile }>('/api/eval/token', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  searchRestaurants: (token: string, params: Record<string, string | number | boolean | undefined>) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '' && v !== false) sp.set(k, String(v));
    }
    return apiFetch<{ restaurants: RestaurantView[]; total_found: number; city_used: string }>(
      `/api/restaurants?${sp.toString()}`,
      {},
      token
    );
  },

  getMenu: (
    token: string,
    restaurantId: string,
    params: { safe_only?: boolean; veg_only?: boolean; jain_only?: boolean } = {}
  ) => {
    const sp = new URLSearchParams();
    if (params.safe_only) sp.set('safe_only', 'true');
    if (params.veg_only) sp.set('veg_only', 'true');
    if (params.jain_only) sp.set('jain_only', 'true');
    const qs = sp.toString();
    return apiFetch<{
      restaurant: RestaurantView;
      dishes: DishWithSafety[];
      injection_notices: string[];
    }>(`/api/restaurants/${restaurantId}/menu${qs ? `?${qs}` : ''}`, {}, token);
  },

  getCart: (token: string) => apiFetch<{ cart: Cart }>('/api/cart', {}, token),

  addToCart: (
    token: string,
    dishId: string,
    quantity = 1,
    clearIfDifferent = false
  ) =>
    apiFetch<{ cart: Cart }>(
      '/api/cart/items',
      {
        method: 'POST',
        body: JSON.stringify({
          dish_id: dishId,
          quantity,
          clear_if_different_restaurant: clearIfDifferent,
        }),
      },
      token
    ),

  updateCartItem: (token: string, dishId: string, quantity: number) =>
    apiFetch<{ cart: Cart }>(
      `/api/cart/items/${dishId}`,
      { method: 'PATCH', body: JSON.stringify({ quantity }) },
      token
    ),

  clearCart: (token: string) => apiFetch<{ cart: Cart }>('/api/cart', { method: 'DELETE' }, token),

  previewOrder: (token: string) =>
    apiFetch<{ confirmation: OrderConfirmation }>(
      '/api/cart/preview',
      { method: 'POST', body: JSON.stringify({}) },
      token
    ),

  placeOrder: (token: string, confirmationId: string, highValueConfirmed = false) =>
    apiFetch<{ order: Order }>(
      '/api/orders',
      {
        method: 'POST',
        body: JSON.stringify({
          confirmation_id: confirmationId,
          high_value_confirmed: highValueConfirmed,
        }),
      },
      token
    ),

  getOrders: (token: string) => apiFetch<{ orders: Order[] }>('/api/orders', {}, token),

  cancelOrder: (token: string, orderId: string, reason?: string) =>
    apiFetch<{ order: Order }>(
      `/api/orders/${orderId}/cancel`,
      { method: 'POST', body: JSON.stringify({ reason }) },
      token
    ),

  advanceOrder: (token: string, orderId: string) =>
    apiFetch<{ order: Order }>(`/api/orders/${orderId}/advance`, { method: 'POST' }, token),

  getGenieSuggestions: (token: string) =>
    apiFetch<{ context_label: string; prompts: string[] }>('/api/genie/suggestions', {}, token),

  getGenieHistory: (token: string) =>
    apiFetch<{ messages: ChatMessage[]; cart: Cart }>('/api/genie/history', {}, token),

  resetGenie: (token: string) => apiFetch<{ ok: boolean }>('/api/genie/reset', { method: 'POST' }, token),

  getEvalResults: () =>
    apiFetch<{ available: boolean; summary: EvalSummary | null }>('/api/eval/results'),

  createGroupOrder: (token: string, restaurantId: string) =>
    apiFetch<{ group: GroupOrder }>(
      '/api/groups',
      { method: 'POST', body: JSON.stringify({ restaurant_id: restaurantId }) },
      token
    ),

  getGroupOrder: (code: string) =>
    apiFetch<{ group: GroupOrder; dishes: DishWithSafety[] }>(`/api/groups/${code}`),

  addGroupItem: (code: string, participantName: string, dishId: string, quantity = 1) =>
    apiFetch<{ group: GroupOrder }>(`/api/groups/${code}/items`, {
      method: 'POST',
      body: JSON.stringify({ participant_name: participantName, dish_id: dishId, quantity }),
    }),

  checkoutGroupOrder: (token: string, code: string) =>
    apiFetch<{ cart: Cart; blocked: string[] }>(
      `/api/groups/${code}/checkout`,
      { method: 'POST' },
      token
    ),
};

export interface StreamHandlers {
  onDelta: (text: string) => void;
  onToolCall: (trace: ToolCallTrace) => void;
  onCart: (cart: Cart) => void;
  onPreview: (preview: OrderConfirmation) => void;
  onOrder: (order: Order) => void;
  onDishes: (dishes: ChatDishPreview[]) => void;
  onInjectionNotice: (notice: string) => void;
  onDone: (payload: { message: ChatMessage; cart: Cart; latency_ms: number }) => void;
  onError: (message: string) => void;
}

export async function streamGenieChat(
  token: string,
  message: string,
  pendingConfirmationId: string | null,
  handlers: StreamHandlers
): Promise<void> {
  const res = await fetch('/api/genie/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      message,
      pending_confirmation_id: pendingConfirmationId,
    }),
  });

  if (!res.ok || !res.body) {
    const errBody = await res.json().catch(() => ({}));
    handlers.onError(errBody.error || `Failed to connect to Genie (${res.status})`);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() || '';

    for (const block of blocks) {
      const lines = block.split('\n');
      let eventName = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(dataStr);
      } catch {
        continue;
      }

      if (eventName === 'delta' && typeof parsed.text === 'string') {
        handlers.onDelta(parsed.text);
      } else if (eventName === 'tool_call') {
        handlers.onToolCall(parsed as unknown as ToolCallTrace);
      } else if (eventName === 'cart' && parsed.cart) {
        handlers.onCart(parsed.cart as Cart);
      } else if (eventName === 'preview' && parsed.preview) {
        handlers.onPreview(parsed.preview as OrderConfirmation);
      } else if (eventName === 'order' && parsed.order) {
        handlers.onOrder(parsed.order as Order);
      } else if (eventName === 'dishes' && Array.isArray(parsed.dishes)) {
        handlers.onDishes(parsed.dishes as ChatDishPreview[]);
      } else if (eventName === 'injection_notice' && typeof parsed.notice === 'string') {
        handlers.onInjectionNotice(parsed.notice);
      } else if (eventName === 'done') {
        handlers.onDone(parsed as { message: ChatMessage; cart: Cart; latency_ms: number });
      } else if (eventName === 'error') {
        handlers.onError(String(parsed.error || 'Unknown streaming error'));
      }
    }
  }
}

export async function callMcpJsonRpc(
  token: string,
  method: string,
  params: Record<string, unknown> = {}
): Promise<unknown> {
  const res = await fetch('/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: Date.now(),
      method,
      params,
    }),
  });
  return res.json();
}
