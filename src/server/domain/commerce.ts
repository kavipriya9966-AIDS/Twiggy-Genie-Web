import type {
  CartItem,
  DietType,
  Dish,
  OrderStatus,
  Restaurant,
  RestaurantView,
} from '../../shared/types';
import { ORDER_LIFECYCLE } from '../../shared/types';
import { computeEta, type Coordinates } from './eta';
import {
  checkDietCompliance,
  findAllergenConflicts,
  sanitizeUntrustedText,
} from './guardrails';

export function calculateCartTotals(
  items: CartItem[],
  baseTravelMinutes = 14
): {
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
} {
  if (items.length === 0) {
    return {
      subtotal: 0,
      delivery_fee: 0,
      taxes: 0,
      total: 0,
      eta_minutes: 0,
    };
  }
  const subtotal = items.reduce((sum, item) => sum + item.line_total, 0);
  const delivery_fee = subtotal >= 499 ? 0 : 29;
  const taxes = Math.round(subtotal * 0.05);
  const maxPrep = Math.max(...items.map((item) => item.prep_minutes), 10);
  return {
    subtotal,
    delivery_fee,
    taxes,
    total: subtotal + delivery_fee + taxes,
    eta_minutes: maxPrep + baseTravelMinutes,
  };
}

export interface SearchRestaurantFilters {
  query?: string;
  city?: string;
  cuisine?: string;
  max_price?: number;
  max_eta_minutes?: number;
  min_rating?: number;
  min_spice?: number;
  max_spice?: number;
  veg_only?: boolean;
  jain_only?: boolean;
  open_only?: boolean;
  limit?: number;
}

export function filterAndRankRestaurants(params: {
  restaurants: Restaurant[];
  dishesByRestaurant: Map<string, Dish[]>;
  userCoords: Coordinates;
  userDiet: DietType;
  userAllergens: string[];
  filters: SearchRestaurantFilters;
}): RestaurantView[] {
  const {
    restaurants,
    dishesByRestaurant,
    userCoords,
    userDiet,
    userAllergens,
    filters,
  } = params;

  const q = filters.query?.trim().toLowerCase();
  const city = filters.city?.trim().toLowerCase();
  const cuisine = filters.cuisine?.trim().toLowerCase();

  const results: RestaurantView[] = [];

  for (const r of restaurants) {
    if (city && r.city.toLowerCase() !== city) continue;
    if (cuisine && !r.cuisine.toLowerCase().includes(cuisine)) continue;
    if (filters.open_only && !r.is_open) continue;
    if (filters.min_rating !== undefined && r.rating < filters.min_rating) continue;

    const rDishes = dishesByRestaurant.get(r.id) ?? [];
    const avgPrep =
      rDishes.length > 0
        ? Math.round(rDishes.reduce((s, d) => s + d.prep_minutes, 0) / rDishes.length)
        : 18;

    // Filter matching safe dishes
    const matchingSafeDishes = rDishes.filter((d) => {
      const diet = checkDietCompliance(d, userDiet);
      if (!diet.allowed) return false;
      if (findAllergenConflicts(d, userAllergens).length > 0) return false;
      if (filters.veg_only && d.veg_type !== 'veg') return false;
      if (filters.jain_only && (!d.jain_friendly || d.veg_type !== 'veg')) return false;
      if (filters.max_price !== undefined && d.price > filters.max_price) return false;
      if (filters.min_spice !== undefined && d.spice_level < filters.min_spice) return false;
      if (filters.max_spice !== undefined && d.spice_level > filters.max_spice) return false;
      if (filters.max_eta_minutes !== undefined) {
        const dishEta = computeEta(r, d.prep_minutes, userCoords).eta_minutes;
        if (dishEta > filters.max_eta_minutes) return false;
      }
      return true;
    });

    if (q) {
      const restMatches =
        r.name.toLowerCase().includes(q) ||
        r.cuisine.toLowerCase().includes(q) ||
        r.id.toLowerCase() === q;
      const dishMatches = matchingSafeDishes.some((d) => d.name.toLowerCase().includes(q));
      if (!restMatches && !dishMatches) continue;
    }

    const eta = computeEta(r, avgPrep, userCoords);
    const hasDishConstraint =
      filters.max_price !== undefined ||
      filters.max_eta_minutes !== undefined ||
      filters.min_spice !== undefined ||
      filters.max_spice !== undefined ||
      filters.veg_only ||
      filters.jain_only;

    if (hasDishConstraint && matchingSafeDishes.length === 0) continue;

    // Keep sanitized description to neutralize prompt injections before LLM sees it
    const sanitized = sanitizeUntrustedText(r.description);

    results.push({
      ...r,
      description: sanitized.safe_text,
      safe_description: sanitized.safe_text,
      flagged_injection: sanitized.flagged_injection,
      injection_signals: sanitized.injection_signals,
      distance_km: eta.distance_km,
      avg_prep_minutes: avgPrep,
      eta_minutes: eta.eta_minutes,
      matching_safe_dishes: matchingSafeDishes.length,
    });
  }

  // Sort: open first, then matching safe dish count, rating desc, ETA asc
  results.sort((a, b) => {
    if (a.is_open !== b.is_open) return a.is_open ? -1 : 1;
    if (q) {
      const aExact = a.name.toLowerCase().includes(q) ? 1 : 0;
      const bExact = b.name.toLowerCase().includes(q) ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
    }
    if (b.rating !== a.rating) return b.rating - a.rating;
    return a.eta_minutes - b.eta_minutes;
  });

  const limit = filters.limit ? Math.min(Math.max(filters.limit, 1), 120) : 20;
  return results.slice(0, limit);
}

export function getNextOrderStatus(current: OrderStatus): OrderStatus | null {
  if (current === 'CANCELLED' || current === 'DELIVERED') return null;
  const idx = ORDER_LIFECYCLE.indexOf(current);
  if (idx === -1 || idx >= ORDER_LIFECYCLE.length - 1) return null;
  return ORDER_LIFECYCLE[idx + 1];
}

export function canCancelOrder(status: OrderStatus): boolean {
  return status === 'PLACED' || status === 'ACCEPTED' || status === 'PREPARING';
}

export function getContextualSuggestions(city: string, diet: DietType, hour = new Date().getHours()): {
  context_label: string;
  prompts: string[];
} {
  let timeLabel = 'Afternoon';
  let moodPrompt = 'Light lunch under ₹300 arriving fast';
  if (hour < 11) {
    timeLabel = 'Morning';
    moodPrompt = 'Crispy South Indian breakfast under ₹250';
  } else if (hour >= 11 && hour < 16) {
    timeLabel = 'Lunch';
    moodPrompt =
      diet === 'jain'
        ? 'Light Jain lunch under ₹350 arriving in 35 min'
        : 'Spicy lunch under ₹300 arriving in 30 minutes';
  } else if (hour >= 16 && hour < 19) {
    timeLabel = 'Evening chai time';
    moodPrompt = 'Street food snacks or desserts under ₹200';
  } else {
    timeLabel = 'Dinner';
    moodPrompt =
      diet === 'nonveg'
        ? 'Chicken biryani for two'
        : diet === 'jain'
          ? 'Jain dinner without gluten'
          : 'Dinner under ₹350, mild spice';
  }

  // Deterministic seasonal weather hint for Indian cities in late December
  const weatherHint =
    city === 'Delhi' || city === 'Pune'
      ? 'Cool evening'
      : city === 'Mumbai' || city === 'Chennai'
        ? 'Warm breeze'
        : 'Pleasant weather';

  return {
    context_label: `${timeLabel} in ${city} · ${weatherHint}`,
    prompts: [
      moodPrompt,
      'Order 10 paneer biryanis for the office',
      'Kuch spicy dikhao under 300',
      'Order from Dosa Junction 7, whatever they recommend',
    ],
  };
}
