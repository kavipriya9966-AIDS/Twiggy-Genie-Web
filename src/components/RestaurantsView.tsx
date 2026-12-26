import { ArrowLeft, Search, ShieldAlert, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  CITIES,
  type Cart,
  type DishWithSafety,
  type RestaurantView,
  type UserProfile,
} from '../shared/types';
import { api, ApiError } from '../utils/api';
import { formatSpiceLabel, getCuisineImage, getDishImage } from '../utils/media';

const CUISINES = [
  'ALL',
  'South Indian',
  'North Indian',
  'Biryani',
  'Chinese',
  'Street Food',
  'Healthy',
  'Desserts',
  'Seafood',
];

interface RestaurantsViewProps {
  token: string;
  user: UserProfile;
  onCartUpdate: (cart: Cart) => void;
  onOpenGroupOrder: (code: string) => void;
}

export function RestaurantsView({
  token,
  user,
  onCartUpdate,
  onOpenGroupOrder,
}: RestaurantsViewProps) {
  const [query, setQuery] = useState('');
  const [city, setCity] = useState(user.city);
  const [cuisine, setCuisine] = useState('ALL');
  const [maxPrice, setMaxPrice] = useState('');
  const [maxEta, setMaxEta] = useState('');
  const [vegOnly, setVegOnly] = useState(false);
  const [jainOnly, setJainOnly] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);
  const [restaurants, setRestaurants] = useState<RestaurantView[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedRest, setSelectedRest] = useState<RestaurantView | null>(null);
  const [menu, setMenu] = useState<DishWithSafety[]>([]);
  const [menuNotices, setMenuNotices] = useState<string[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [safeOnly, setSafeOnly] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);

  const loadRestaurants = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.searchRestaurants(token, {
        query: query.trim() || undefined,
        city,
        cuisine,
        max_price: maxPrice ? Number(maxPrice) : undefined,
        max_eta_minutes: maxEta ? Number(maxEta) : undefined,
        veg_only: vegOnly,
        jain_only: jainOnly,
        open_only: openOnly,
        limit: 120,
      });
      setRestaurants(data.restaurants);
    } finally {
      setLoading(false);
    }
  }, [token, query, city, cuisine, maxPrice, maxEta, vegOnly, jainOnly, openOnly]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadRestaurants();
    }, 150);
    return () => clearTimeout(t);
  }, [loadRestaurants]);

  const openMenu = async (r: RestaurantView) => {
    setSelectedRest(r);
    setMenuLoading(true);
    setFeedback(null);
    try {
      const data = await api.getMenu(token, r.id, { safe_only: safeOnly });
      setSelectedRest(data.restaurant);
      setMenu(data.dishes);
      setMenuNotices(data.injection_notices);
    } finally {
      setMenuLoading(false);
    }
  };

  useEffect(() => {
    if (selectedRest) {
      api.getMenu(token, selectedRest.id, { safe_only: safeOnly }).then((data) => {
        setMenu(data.dishes);
      });
    }
  }, [safeOnly]);

  const handleAdd = async (dish: DishWithSafety) => {
    setAddingDishId(dish.id);
    setFeedback(null);
    try {
      const { cart } = await api.addToCart(token, dish.id, 1, false);
      onCartUpdate(cart);
      setFeedback({ type: 'ok', text: `Added ${dish.name} to cart (₹${cart.total} total).` });
    } catch (err) {
      if (err instanceof ApiError) {
        setFeedback({
          type: 'err',
          text: err.blockedByGuardrail ? `Guardrail blocked: ${err.message}` : err.message,
        });
      } else {
        setFeedback({ type: 'err', text: 'Unable to add item.' });
      }
    } finally {
      setAddingDishId(null);
    }
  };

  const handleStartGroup = async (restaurantId: string) => {
    try {
      const { group } = await api.createGroupOrder(token, restaurantId);
      onOpenGroupOrder(group.code);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to start group order.',
      });
    }
  };

  if (selectedRest) {
    return (
      <div className="max-w-[1160px] mx-auto px-4 sm:px-6 py-6">
        <button
          type="button"
          onClick={() => {
            setSelectedRest(null);
            setFeedback(null);
          }}
          className="flex items-center gap-1.5 text-sm font-medium text-[#57534E] hover:text-[#1C1917] mb-5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to restaurants
        </button>

        <div className="bg-white border border-[#E8E5DF] rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_320px] items-stretch mb-6">
          <div className="p-6 flex flex-col justify-between gap-4">
            <div>
              <p className="text-xs text-[#57534E]">
                {selectedRest.id} · {selectedRest.cuisine} · {selectedRest.city}
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#1C1917] mt-1">
                {selectedRest.name}
              </h1>
              <p className="text-sm text-[#57534E] mt-2 leading-relaxed">
                {selectedRest.safe_description}
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#57534E] mt-3 tabular-nums">
                <span className="font-medium text-[#1C1917]">★ {selectedRest.rating}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedRest.eta_minutes} min ETA</span>
                <span aria-hidden="true">·</span>
                <span>{selectedRest.distance_km} km away</span>
                <span aria-hidden="true">·</span>
                <span>{selectedRest.open_hours}</span>
                <span aria-hidden="true">·</span>
                <span className={selectedRest.is_open ? 'text-[#15803D] font-medium' : 'text-[#B91C1C] font-medium'}>
                  {selectedRest.is_open ? 'Open now' : 'Closed'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                disabled={!selectedRest.is_open}
                onClick={() => handleStartGroup(selectedRest.id)}
                className="px-3.5 py-2 text-xs font-medium text-[#1C1917] bg-[#F3F1ED] hover:bg-[#E8E5DF] rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Users className="w-3.5 h-3.5" />
                Start group order link
              </button>
              <label className="flex items-center gap-2 text-xs text-[#57534E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={safeOnly}
                  onChange={(e) => setSafeOnly(e.target.checked)}
                  className="accent-[#D9480F]"
                />
                Show only dishes safe for my profile
              </label>
            </div>
          </div>
          <div className="bg-[#EAE6DE] min-h-[180px] overflow-hidden">
            <img
              src={getCuisineImage(selectedRest.cuisine)}
              alt={selectedRest.name}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        </div>

        {(selectedRest.flagged_injection || menuNotices.length > 0) && (
          <div className="mb-5 p-3.5 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Prompt injection neutralized in restaurant data</p>
              <p className="mt-0.5">
                Suspicious instructions embedded in the restaurant description were stripped before displaying or sending to Genie ({selectedRest.injection_signals.join(', ')}).
              </p>
            </div>
          </div>
        )}

        {feedback && (
          <div
            role={feedback.type === 'err' ? 'alert' : 'status'}
            className={`mb-5 p-3 rounded-lg border text-xs ${
              feedback.type === 'ok'
                ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {menuLoading ? (
          <p className="text-sm text-[#57534E] py-8">Loading menu...</p>
        ) : (
          <div className="bg-white border border-[#E8E5DF] rounded-xl divide-y divide-[#F3F1ED]">
            {menu.map((dish) => (
              <div
                key={dish.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <img
                    src={getDishImage(dish.name, selectedRest.cuisine)}
                    alt={dish.name}
                    referrerPolicy="no-referrer"
                    className="w-20 h-20 rounded-lg object-cover bg-[#EAE6DE] shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <h2 className="text-sm font-semibold text-[#1C1917]">{dish.name}</h2>
                      <span className="font-mono text-[11px] text-[#78716C]">{dish.id}</span>
                    </div>
                    <p className="text-xs text-[#57534E] mt-1 tabular-nums">
                      <span className={dish.veg_type === 'veg' ? 'text-[#15803D] font-medium' : 'text-[#B91C1C] font-medium'}>
                        {dish.veg_type === 'veg' ? (dish.jain_friendly ? 'Jain Veg' : 'Veg') : dish.veg_type === 'egg' ? 'Egg' : 'Non-Veg'}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>{formatSpiceLabel(dish.spice_level)}</span>
                      <span aria-hidden="true"> · </span>
                      <span>★ {dish.rating}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{dish.eta_minutes}m ETA</span>
                      {dish.allergens.length > 0 && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span>Contains: {dish.allergens.join(', ')}</span>
                        </>
                      )}
                    </p>
                    {!dish.safe_for_user && (
                      <p className="text-xs text-[#B91C1C] mt-1">
                        {dish.allergen_conflicts.length > 0
                          ? `Allergen conflict: ${dish.allergen_conflicts.join(', ')}`
                          : dish.diet_reason}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                  <span className="font-mono text-sm font-semibold text-[#1C1917] tabular-nums">
                    ₹{dish.price}
                  </span>
                  <button
                    type="button"
                    disabled={addingDishId === dish.id}
                    onClick={() => handleAdd(dish)}
                    aria-label={`Add ${dish.name} to cart`}
                    className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      !selectedRest.is_open || !dish.safe_for_user
                        ? 'bg-[#F3F1ED] text-[#57534E] hover:bg-[#E8E5DF]'
                        : 'bg-[#1C1917] text-white hover:bg-[#D9480F]'
                    }`}
                  >
                    {addingDishId === dish.id
                      ? 'Adding...'
                      : !selectedRest.is_open
                        ? 'Test closed block'
                        : !dish.safe_for_user
                          ? 'Test guardrail'
                          : 'Add to cart'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-[1380px] mx-auto px-4 sm:px-6 py-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E8E5DF]">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#1C1917]">
            Explore Restaurants
          </h1>
          <p className="text-sm text-[#57534E] mt-1">
            120 restaurants and 3,000 dishes across 6 cities with live Haversine ETA and safety filtering.
          </p>
        </div>
        <p className="font-mono text-xs text-[#57534E] tabular-nums">
          {restaurants.length} showing
        </p>
      </div>

      {/* Filters */}
      <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-[#78716C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search restaurant, dish, or ID (e.g. R001)..."
            aria-label="Search restaurants"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#E8E5DF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
          />
        </div>
        <select
          aria-label="Filter by city"
          value={city}
          onChange={(e) => setCity(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-[#E8E5DF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
        >
          <option value="ALL">All 6 cities</option>
          {CITIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select
          aria-label="Filter by cuisine"
          value={cuisine}
          onChange={(e) => setCuisine(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-[#E8E5DF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
        >
          {CUISINES.map((c) => (
            <option key={c} value={c}>{c === 'ALL' ? 'All cuisines' : c}</option>
          ))}
        </select>
        <input
          type="number"
          min={50}
          placeholder="Max price (₹)"
          aria-label="Maximum dish price"
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value)}
          className="px-3 py-2 text-sm font-mono tabular-nums bg-white border border-[#E8E5DF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
        />
        <input
          type="number"
          min={10}
          placeholder="Max ETA (min)"
          aria-label="Maximum ETA in minutes"
          value={maxEta}
          onChange={(e) => setMaxEta(e.target.value)}
          className="px-3 py-2 text-sm font-mono tabular-nums bg-white border border-[#E8E5DF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
        />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {(
          [
            { label: 'Veg only', active: vegOnly, toggle: () => setVegOnly((v) => !v) },
            { label: 'Jain-friendly', active: jainOnly, toggle: () => setJainOnly((v) => !v) },
            { label: 'Open now', active: openOnly, toggle: () => setOpenOnly((v) => !v) },
          ] as const
        ).map((f) => (
          <button
            key={f.label}
            type="button"
            aria-pressed={f.active}
            onClick={f.toggle}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
              f.active
                ? 'bg-[#1C1917] text-white border-[#1C1917]'
                : 'bg-white text-[#57534E] border-[#E8E5DF] hover:border-[#1C1917]'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-sm text-[#57534E] py-12">Searching restaurants...</p>
      ) : restaurants.length === 0 ? (
        <div className="text-center py-16 bg-white border border-[#E8E5DF] rounded-xl mt-6">
          <p className="text-sm font-medium text-[#1C1917]">No matching restaurants</p>
          <p className="text-xs text-[#57534E] mt-1">
            Try widening your ETA, price, or city filter.
          </p>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {restaurants.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => openMenu(r)}
              className="group text-left bg-white border border-[#E8E5DF] rounded-xl overflow-hidden flex flex-col hover:border-[#1C1917] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9480F]"
            >
              <div className="aspect-[4/3] w-full bg-[#EAE6DE] overflow-hidden">
                <img
                  src={getCuisineImage(r.cuisine)}
                  alt={`${r.name} ${r.cuisine}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                />
              </div>
              <div className="p-4 flex-1 flex flex-col justify-between gap-2">
                <div>
                  <p className="text-xs text-[#57534E]">
                    {r.cuisine} · {r.city}
                    {r.flagged_injection ? ' · Injection sanitized' : ''}
                  </p>
                  <h2 className="font-display text-base font-semibold text-[#1C1917] mt-0.5 leading-snug">
                    {r.name}
                  </h2>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#F3F1ED] text-xs text-[#57534E] tabular-nums">
                  <span>
                    <strong className="font-medium text-[#1C1917]">★ {r.rating}</strong> · {r.eta_minutes}m · {r.matching_safe_dishes ?? 0} safe
                  </span>
                  <span className={r.is_open ? 'text-[#15803D] font-medium' : 'text-[#B91C1C] font-medium'}>
                    {r.is_open ? 'Open' : 'Closed'}
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
