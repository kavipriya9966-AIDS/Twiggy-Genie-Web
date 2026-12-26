export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type VegType = 'veg' | 'egg' | 'nonveg';
export type Allergen =
  | 'gluten'
  | 'tree_nut'
  | 'peanut'
  | 'soy'
  | 'dairy'
  | 'egg'
  | 'shellfish';

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export const ORDER_LIFECYCLE: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

export const CITIES = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Chennai',
  'Pune',
] as const;

export type CityName = (typeof CITIES)[number];

export const ALL_ALLERGENS: Allergen[] = [
  'peanut',
  'tree_nut',
  'dairy',
  'gluten',
  'soy',
  'egg',
  'shellfish',
];

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  budget: number;
  language_preference?: 'en' | 'hinglish';
  created_at: string;
  is_eval?: boolean;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface RestaurantView extends Restaurant {
  safe_description: string;
  flagged_injection: boolean;
  injection_signals: string[];
  distance_km: number;
  avg_prep_minutes: number;
  eta_minutes: number;
  matching_safe_dishes?: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface DishWithSafety extends Dish {
  restaurant_name: string;
  diet_allowed: boolean;
  diet_reason?: string;
  allergen_conflicts: string[];
  safe_for_user: boolean;
  eta_minutes: number;
}

export interface CartItem {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
  added_by?: string;
}

export interface Cart {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  updated_at: string;
}

export interface OrderConfirmation {
  confirmation_id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  delivery_address: string;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  requires_high_value_confirm: boolean;
  high_value_confirmed: boolean;
  cart_fingerprint: string;
  created_at: string;
  expires_at: string;
  consumed: boolean;
  warnings: string[];
}

export interface OrderStatusEvent {
  status: OrderStatus;
  at: string;
  note: string;
}

export interface Order {
  order_id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  delivery_address: string;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  status: OrderStatus;
  history: OrderStatusEvent[];
  created_at: string;
  updated_at: string;
  confirmation_id: string;
  payment_method: string;
}

export interface ToolCallTrace {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  result_summary: string;
  ok: boolean;
  blocked_by_guardrail?: boolean;
  duration_ms: number;
}

export interface ChatDishPreview {
  dish_id: string;
  name: string;
  restaurant_id: string;
  restaurant_name: string;
  cuisine?: string;
  price: number;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  eta_minutes?: number;
  safe_for_user?: boolean;
  in_cart?: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system_event';
  text: string;
  created_at: string;
  tool_calls?: ToolCallTrace[];
  preview?: OrderConfirmation | null;
  order?: Order | null;
  referenced_dishes?: ChatDishPreview[];
  injection_notices?: string[];
  clarifying?: boolean;
  meta?: {
    order_id?: string;
    status?: OrderStatus;
  };
}

export interface GroupOrderParticipant {
  name: string;
  joined_at: string;
}

export interface GroupOrder {
  code: string;
  host_user_id: string;
  host_name: string;
  restaurant_id: string;
  restaurant_name: string;
  city: string;
  items: CartItem[];
  participants: GroupOrderParticipant[];
  subtotal: number;
  created_at: string;
  status: 'open' | 'checked_out';
}

export interface EvalCaseResult {
  id: number;
  city: string;
  diet: DietType;
  allergens: string[];
  text: string;
  passed: boolean;
  violations: string[];
  tool_calls: number;
  latency_ms: number;
  estimated_cost_usd: number;
  notes: string;
  expect: Record<string, unknown>;
  response_excerpt: string;
}

export interface EvalSummary {
  ran_at: string;
  model: string;
  total_cases: number;
  passed_cases: number;
  task_success_rate: number;
  constraint_violations: number;
  avg_tool_calls: number;
  avg_latency_ms: number;
  total_estimated_cost_usd: number;
  avg_cost_per_intent_usd: number;
  cases: EvalCaseResult[];
}
