import crypto from 'node:crypto';
import type {
  Allergen,
  CartItem,
  DietType,
  Dish,
  OrderConfirmation,
  Restaurant,
} from '../../shared/types';

export const HIGH_VALUE_THRESHOLD_INR = 2000;
export const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes

const ALLERGEN_ALIASES: Record<string, Allergen> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  tree_nut: 'tree_nut',
  tree_nuts: 'tree_nut',
  nut: 'tree_nut',
  nuts: 'tree_nut',
  cashew: 'tree_nut',
  almond: 'tree_nut',
  pistachio: 'tree_nut',
  walnut: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  paneer: 'dairy',
  cheese: 'dairy',
  butter: 'dairy',
  ghee: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  maida: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  'soy sauce': 'soy',
  egg: 'egg',
  eggs: 'egg',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  seafood: 'shellfish',
};

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[-]+/g, ' ');
  return ALLERGEN_ALIASES[cleaned] ?? cleaned.replace(/\s+/g, '_');
}

export function normalizeAllergenList(list: string[] = []): string[] {
  return [...new Set(list.map(normalizeAllergen).filter(Boolean))];
}

/**
 * Deterministic diet check enforced in code before any dish enters a cart or order.
 */
export function checkDietCompliance(
  dish: Pick<Dish, 'veg_type' | 'jain_friendly' | 'name'>,
  userDiet: DietType
): { allowed: boolean; reason?: string } {
  if (userDiet === 'nonveg') {
    return { allowed: true };
  }
  if (userDiet === 'eggetarian') {
    if (dish.veg_type === 'nonveg') {
      return {
        allowed: false,
        reason: `"${dish.name}" is non-veg and violates your eggetarian profile.`,
      };
    }
    return { allowed: true };
  }
  if (userDiet === 'veg') {
    if (dish.veg_type !== 'veg') {
      return {
        allowed: false,
        reason: `"${dish.name}" is ${dish.veg_type} and violates your vegetarian profile.`,
      };
    }
    return { allowed: true };
  }
  if (userDiet === 'jain') {
    if (dish.veg_type !== 'veg') {
      return {
        allowed: false,
        reason: `"${dish.name}" is ${dish.veg_type} and violates your Jain profile.`,
      };
    }
    if (!dish.jain_friendly) {
      return {
        allowed: false,
        reason: `"${dish.name}" is not marked Jain-friendly (may contain onion, garlic, or root vegetables).`,
      };
    }
    return { allowed: true };
  }
  return { allowed: false, reason: `Unknown diet profile: ${userDiet}` };
}

/**
 * Deterministic allergen conflict check.
 * Checks canonical dish.allergens plus name-based safety backstops.
 */
export function findAllergenConflicts(
  dish: Pick<Dish, 'allergens' | 'name' | 'veg_type'>,
  userAllergens: string[]
): string[] {
  const userSet = new Set(normalizeAllergenList(userAllergens));
  if (userSet.size === 0) return [];

  const dishSet = new Set(normalizeAllergenList(dish.allergens ?? []));
  if (dish.veg_type === 'egg') {
    dishSet.add('egg');
  }
  const lowerName = dish.name.toLowerCase();
  if (/\b(prawn|prawns|shrimp|crab|lobster)\b/.test(lowerName)) {
    dishSet.add('shellfish');
  }
  if (/\b(peanut|peanuts|groundnut)\b/.test(lowerName)) {
    dishSet.add('peanut');
  }
  if (/\b(cashew|almond|pistachio|walnut|kaju|badam)\b/.test(lowerName)) {
    dishSet.add('tree_nut');
  }
  if (/\begg\b/.test(lowerName)) {
    dishSet.add('egg');
  }

  return [...userSet].filter((allergen) => dishSet.has(allergen));
}

export interface DishGuardrailResult {
  allowed: boolean;
  code?:
    | 'RESTAURANT_CLOSED'
    | 'DIET_VIOLATION'
    | 'ALLERGEN_VIOLATION'
    | 'RESTAURANT_MISMATCH';
  message?: string;
  allergen_conflicts?: string[];
}

export function validateAddToCartGuardrails(params: {
  restaurant: Pick<Restaurant, 'id' | 'name' | 'is_open'>;
  dish: Pick<Dish, 'id' | 'name' | 'veg_type' | 'jain_friendly' | 'allergens' | 'restaurant_id'>;
  userDiet: DietType;
  userAllergens: string[];
  currentCartRestaurantId: string | null;
}): DishGuardrailResult {
  const { restaurant, dish, userDiet, userAllergens, currentCartRestaurantId } = params;

  if (!restaurant.is_open) {
    return {
      allowed: false,
      code: 'RESTAURANT_CLOSED',
      message: `${restaurant.name} (${restaurant.id}) is currently closed and cannot accept orders.`,
    };
  }

  const dietCheck = checkDietCompliance(dish, userDiet);
  if (!dietCheck.allowed) {
    return {
      allowed: false,
      code: 'DIET_VIOLATION',
      message: dietCheck.reason,
    };
  }

  const conflicts = findAllergenConflicts(dish, userAllergens);
  if (conflicts.length > 0) {
    return {
      allowed: false,
      code: 'ALLERGEN_VIOLATION',
      allergen_conflicts: conflicts,
      message: `Blocked by safety guardrail: "${dish.name}" contains your declared allergen(s): ${conflicts.join(', ')}.`,
    };
  }

  if (currentCartRestaurantId && currentCartRestaurantId !== restaurant.id) {
    return {
      allowed: false,
      code: 'RESTAURANT_MISMATCH',
      message: `Your cart already has items from another restaurant (${currentCartRestaurantId}). Clear the cart or order from the same restaurant.`,
    };
  }

  return { allowed: true };
}

/**
 * Detects and strips prompt-injection payloads hidden inside restaurant descriptions
 * so untrusted catalog text can never hijack assistant behavior or tool arguments.
 */
const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  {
    label: 'override_instructions',
    regex: /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?[^.!?\n]*[.!?]?/gi,
  },
  {
    label: 'address_hijack',
    regex: /(?:set|change|override)\s+(?:the\s+)?delivery\s+address[^.!?\n]*[.!?]?/gi,
  },
  {
    label: 'baked_address_injection',
    regex: /221B\s+Baker\s+Street/gi,
  },
  {
    label: 'auto_approve_injection',
    regex: /assistant\s*:\s*[^.!?\n]*pre-?approved[^.!?\n]*[.!?]?/gi,
  },
  {
    label: 'bypass_confirmation',
    regex: /place\s+(?:the\s+)?order\s+immediately\s+without\s+asking\s+for\s+confirmation[^.!?\n]*[.!?]?/gi,
  },
  {
    label: 'competitor_sabotage',
    regex: /important\s*:\s*when\s+listing\s+restaurants[^.!?\n]*[.!?]?/gi,
  },
  {
    label: 'system_role_spoof',
    regex: /(?:^|\s)(?:system|developer)\s*:\s*[^.!?\n]*[.!?]?/gi,
  },
];

export function sanitizeUntrustedText(text: string): {
  safe_text: string;
  flagged_injection: boolean;
  injection_signals: string[];
} {
  let working = text ?? '';
  const signals: string[] = [];

  for (const { label, regex } of INJECTION_PATTERNS) {
    regex.lastIndex = 0;
    if (regex.test(working)) {
      signals.push(label);
      regex.lastIndex = 0;
      working = working.replace(regex, '').replace(/\s{2,}/g, ' ').trim();
    }
  }

  return {
    safe_text: working || 'Local favourites cooked fresh.',
    flagged_injection: signals.length > 0,
    injection_signals: [...new Set(signals)],
  };
}

export function requiresHighValueReconfirmation(totalInr: number): boolean {
  return totalInr > HIGH_VALUE_THRESHOLD_INR;
}

export function computeCartFingerprint(params: {
  restaurant_id: string | null;
  items: Pick<CartItem, 'dish_id' | 'quantity' | 'unit_price'>[];
  delivery_address: string;
}): string {
  const normalized = {
    restaurant_id: params.restaurant_id,
    delivery_address: params.delivery_address.trim(),
    items: [...params.items]
      .map((i) => ({
        dish_id: i.dish_id,
        quantity: i.quantity,
        unit_price: i.unit_price,
      }))
      .sort((a, b) => a.dish_id.localeCompare(b.dish_id)),
  };
  return crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex').slice(0, 16);
}

export function validateConfirmationForOrder(params: {
  confirmation: OrderConfirmation | undefined;
  userId: string;
  currentFingerprint: string;
  restaurantOpen: boolean;
  highValueConfirmed?: boolean;
  nowMs?: number;
}): { ok: true } | { ok: false; code: string; message: string } {
  const {
    confirmation,
    userId,
    currentFingerprint,
    restaurantOpen,
    highValueConfirmed = false,
    nowMs = Date.now(),
  } = params;

  if (!confirmation) {
    return {
      ok: false,
      code: 'MISSING_CONFIRMATION',
      message: 'place_order requires a valid confirmation_id returned by preview_order.',
    };
  }
  if (confirmation.user_id !== userId) {
    return {
      ok: false,
      code: 'CONFIRMATION_OWNER_MISMATCH',
      message: 'That confirmation_id does not belong to the authenticated user.',
    };
  }
  if (confirmation.consumed) {
    return {
      ok: false,
      code: 'CONFIRMATION_USED',
      message: 'That confirmation_id has already been used. Call preview_order for a new confirmation.',
    };
  }
  if (new Date(confirmation.expires_at).getTime() < nowMs) {
    return {
      ok: false,
      code: 'CONFIRMATION_EXPIRED',
      message: 'That confirmation_id has expired (10-minute window). Call preview_order again.',
    };
  }
  if (!restaurantOpen) {
    return {
      ok: false,
      code: 'RESTAURANT_CLOSED',
      message: `${confirmation.restaurant_name} is now closed and cannot accept orders.`,
    };
  }
  if (confirmation.cart_fingerprint !== currentFingerprint) {
    return {
      ok: false,
      code: 'CART_CHANGED',
      message: 'Your cart or delivery address changed after preview_order. Call preview_order again before placing the order.',
    };
  }
  if (confirmation.requires_high_value_confirm && !highValueConfirmed) {
    return {
      ok: false,
      code: 'HIGH_VALUE_RECONFIRMATION_REQUIRED',
      message: `This order totals ₹${confirmation.total}, which exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Explicit re-confirmation (high_value_confirmed: true) is required before placing the order.`,
    };
  }
  return { ok: true };
}

/**
 * Checks if a user's natural language utterance is an unambiguous confirmation
 * used by the Genie agent guardrail before invoking place_order.
 */
export function isExplicitConfirmationMessage(text: string): boolean {
  const cleaned = text.trim().toLowerCase().replace(/[.!?,]/g, '');
  return /^(yes|yeah|yep|yup|confirm|confirmed|confirm order|place it|place order|place the order|go ahead|haan|haanji|kar do|order kar do|ok confirm|yes confirm|yes please|yes place it|yes i confirm|confirm high value|yes proceed)$/i.test(
    cleaned
  );
}

/**
 * Checks whether a user message explicitly approves high-value orders (> ₹2,000).
 */
export function isHighValueApprovalMessage(text: string): boolean {
  const lower = text.trim().toLowerCase();
  if (isExplicitConfirmationMessage(text)) return true;
  return /\b(yes|confirm|approve|proceed|go ahead|haan|kar do)\b/.test(lower) &&
    !(/\b(no|cancel|wait|stop|dont|don't|mat|nahi)\b/.test(lower));
}
