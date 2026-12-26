import { AlertTriangle, CheckCircle2, Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { Cart, OrderConfirmation } from '../shared/types';
import { getDishImage } from '../utils/media';

interface CartPanelProps {
  cart: Cart | null;
  preview: OrderConfirmation | null;
  onUpdateQty: (dishId: string, quantity: number) => Promise<void>;
  onClearCart: () => Promise<void>;
  onPreview: () => Promise<void>;
  onPlaceOrder: (confirmationId: string, highValueConfirmed: boolean) => Promise<void>;
  onDismissPreview: () => void;
  busy?: boolean;
}

export function CartPanel({
  cart,
  preview,
  onUpdateQty,
  onClearCart,
  onPreview,
  onPlaceOrder,
  onDismissPreview,
  busy = false,
}: CartPanelProps) {
  const [highValueAck, setHighValueAck] = useState(false);

  const items = cart?.items ?? [];
  const isEmpty = items.length === 0;

  return (
    <aside
      aria-label="Live cart"
      className="bg-white border border-[#E8E5DF] rounded-xl flex flex-col max-h-[calc(100vh-116px)] lg:sticky lg:top-22"
    >
      <div className="px-5 py-4 border-b border-[#E8E5DF] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold text-[#1C1917] flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-[#57534E] shrink-0" />
            Live Cart
          </h2>
          {cart?.restaurant_name ? (
            <p className="text-xs text-[#57534E] truncate mt-0.5">
              {cart.restaurant_name} · ~{cart.eta_minutes} min ETA
            </p>
          ) : (
            <p className="text-xs text-[#78716C] mt-0.5">No restaurant selected</p>
          )}
        </div>
        {!isEmpty && (
          <button
            type="button"
            disabled={busy}
            onClick={onClearCart}
            aria-label="Clear cart"
            className="p-1.5 text-[#78716C] hover:text-[#B91C1C] rounded-lg hover:bg-[#FEF2F2] cursor-pointer transition-colors"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="px-5 py-4 flex-1 overflow-y-auto thin-scroll">
        {isEmpty ? (
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-[#1C1917]">Your cart is empty</p>
            <p className="text-xs text-[#78716C] mt-1 leading-relaxed">
              Ask Genie to pick a dish or browse Restaurants to add items safely.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#F3F1ED]">
            {items.map((item) => (
              <li key={item.dish_id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-2.5 min-w-0">
                  <img
                    src={getDishImage(item.dish_name)}
                    alt={item.dish_name}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-md object-cover bg-[#EAE6DE] shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#1C1917] leading-snug">{item.dish_name}</p>
                    <p className="text-xs text-[#57534E] mt-0.5 tabular-nums">
                      {item.veg_type === 'veg' ? (item.jain_friendly ? 'Jain Veg' : 'Veg') : item.veg_type === 'egg' ? 'Egg' : 'Non-Veg'}
                      {' · '}₹{item.unit_price} each
                      {item.added_by ? ` · by ${item.added_by}` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  <span className="font-mono text-xs font-medium text-[#1C1917] tabular-nums">
                    ₹{item.line_total}
                  </span>
                  <div className="flex items-center border border-[#E8E5DF] rounded-md">
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Decrease quantity of ${item.dish_name}`}
                      onClick={() => onUpdateQty(item.dish_id, item.quantity - 1)}
                      className="p-1 text-[#57534E] hover:text-[#1C1917] cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="px-2 font-mono text-xs tabular-nums text-[#1C1917]">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Increase quantity of ${item.dish_name}`}
                      onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                      className="p-1 text-[#57534E] hover:text-[#1C1917] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* Active Confirmation Preview Card */}
        {preview && !preview.consumed && !isEmpty && (
          <div className="mt-4 p-3.5 rounded-lg bg-[#FAF9F7] border border-[#E8E5DF]">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1C1917]">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                Order preview ready
              </div>
              <button
                type="button"
                onClick={() => {
                  setHighValueAck(false);
                  onDismissPreview();
                }}
                className="text-[11px] text-[#78716C] hover:text-[#1C1917] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
            <p className="font-mono text-[11px] text-[#57534E] mt-1">
              ID: {preview.confirmation_id}
            </p>
            <p className="text-xs text-[#57534E] mt-1 leading-snug">
              Deliver to: {preview.delivery_address}
            </p>

            {preview.warnings.length > 0 && (
              <div className="mt-2.5 p-2.5 rounded-md bg-[#FFFBEB] border border-[#FDE68A] text-[11px] text-[#92400E] space-y-1">
                {preview.warnings.map((w, idx) => (
                  <p key={idx} className="flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </p>
                ))}
              </div>
            )}

            {preview.requires_high_value_confirm && (
              <label className="mt-2.5 flex items-start gap-2 text-xs text-[#1C1917] cursor-pointer">
                <input
                  type="checkbox"
                  checked={highValueAck}
                  onChange={(e) => setHighValueAck(e.target.checked)}
                  className="mt-0.5 accent-[#D9480F]"
                />
                <span>I confirm placing this high-value order above ₹2,000.</span>
              </label>
            )}

            <button
              type="button"
              disabled={busy || (preview.requires_high_value_confirm && !highValueAck)}
              onClick={async () => {
                await onPlaceOrder(
                  preview.confirmation_id,
                  preview.requires_high_value_confirm ? highValueAck : false
                );
                setHighValueAck(false);
              }}
              className="mt-3 w-full py-2.5 px-4 text-sm font-medium text-white bg-[#D9480F] hover:bg-[#BF3D0B] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              Confirm &amp; Place Order · ₹{preview.total}
            </button>
          </div>
        )}
      </div>

      {!isEmpty && cart && (
        <div className="px-5 py-4 border-t border-[#E8E5DF] space-y-2 bg-[#FAF9F7]/60 rounded-b-xl">
          <div className="flex justify-between text-xs text-[#57534E]">
            <span>Item subtotal</span>
            <span className="font-mono tabular-nums">₹{cart.subtotal}</span>
          </div>
          <div className="flex justify-between text-xs text-[#57534E]">
            <span>Delivery fee {cart.subtotal >= 499 ? '(free ₹499+)' : ''}</span>
            <span className="font-mono tabular-nums">₹{cart.delivery_fee}</span>
          </div>
          <div className="flex justify-between text-xs text-[#57534E]">
            <span>Taxes &amp; GST (5%)</span>
            <span className="font-mono tabular-nums">₹{cart.taxes}</span>
          </div>
          <div className="pt-2 border-t border-[#E8E5DF] flex justify-between text-sm font-semibold text-[#1C1917]">
            <span>To pay</span>
            <span className="font-mono tabular-nums">₹{cart.total}</span>
          </div>
          {!preview && (
            <button
              type="button"
              disabled={busy}
              onClick={onPreview}
              className="mt-2 w-full py-2.5 px-4 text-sm font-medium text-white bg-[#1C1917] hover:bg-[#332E2A] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              Preview Order
            </button>
          )}
        </div>
      )}
    </aside>
  );
}
