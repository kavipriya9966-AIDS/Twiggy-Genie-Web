import { CheckCircle2, FastForward, RotateCcw, XCircle } from 'lucide-react';
import { ORDER_LIFECYCLE, type Order } from '../shared/types';
import { getDishImage } from '../utils/media';

interface OrdersViewProps {
  orders: Order[];
  onCancel: (orderId: string) => Promise<void>;
  onAdvance: (orderId: string) => Promise<void>;
  onReorder: (order: Order) => Promise<void>;
  busyOrderId: string | null;
}

const STATUS_LABELS: Record<string, string> = {
  PLACED: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'On the way',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

export function OrdersView({
  orders,
  onCancel,
  onAdvance,
  onReorder,
  busyOrderId,
}: OrdersViewProps) {
  return (
    <div className="max-w-[1040px] mx-auto px-4 sm:px-6 py-6">
      <div className="pb-5 border-b border-[#E8E5DF]">
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#1C1917]">
          Orders &amp; Live Tracking
        </h1>
        <p className="text-sm text-[#57534E] mt-1">
          Order status updates stream automatically via SSE from Twiggy’s lifecycle simulator.
        </p>
      </div>

      {orders.length === 0 ? (
        <div className="mt-6 bg-white border border-[#E8E5DF] rounded-xl py-16 text-center px-6">
          <p className="text-sm font-medium text-[#1C1917]">No orders yet</p>
          <p className="text-xs text-[#57534E] mt-1">
            Confirm a cart in Genie or Restaurants to watch the live delivery tracker.
          </p>
        </div>
      ) : (
        <div className="mt-6 space-y-5">
          {orders.map((order) => {
            const isCancelled = order.status === 'CANCELLED';
            const isDelivered = order.status === 'DELIVERED';
            const currentIdx = ORDER_LIFECYCLE.indexOf(order.status);
            const canCancel = ['PLACED', 'ACCEPTED', 'PREPARING'].includes(order.status);

            return (
              <article
                key={order.order_id}
                className="bg-white border border-[#E8E5DF] rounded-xl p-5 sm:p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#F3F1ED]">
                  <div>
                    <p className="text-xs text-[#57534E] font-mono tabular-nums">
                      {order.order_id} · {order.confirmation_id} · {new Date(order.created_at).toLocaleString()}
                    </p>
                    <h2 className="font-display text-lg font-semibold text-[#1C1917] mt-1">
                      {order.restaurant_name}
                    </h2>
                    <p className="text-xs text-[#57534E] mt-0.5">
                      Deliver to: {order.delivery_address}
                    </p>
                  </div>

                  <div className="text-right">
                    <p
                      className={`text-xs font-semibold flex items-center justify-end gap-1.5 ${
                        isCancelled
                          ? 'text-[#B91C1C]'
                          : isDelivered
                            ? 'text-[#15803D]'
                            : 'text-[#D9480F]'
                      }`}
                    >
                      {isCancelled ? (
                        <XCircle className="w-3.5 h-3.5" />
                      ) : isDelivered ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : null}
                      {STATUS_LABELS[order.status] ?? order.status}
                    </p>
                    <p className="font-mono text-base font-semibold text-[#1C1917] mt-0.5 tabular-nums">
                      ₹{order.total}
                    </p>
                    <p className="text-xs text-[#57534E] tabular-nums">
                      {order.eta_minutes} min ETA
                    </p>
                  </div>
                </div>

                {/* 5-step lifecycle progress bar */}
                {!isCancelled && (
                  <div className="py-5 grid grid-cols-5 gap-2">
                    {ORDER_LIFECYCLE.map((step, idx) => {
                      const done = idx <= currentIdx;
                      return (
                        <div key={step} className="flex flex-col gap-1.5">
                          <div
                            className={`h-1.5 rounded-full transition-colors ${
                              done ? 'bg-[#D9480F]' : 'bg-[#EAE6DE]'
                            }`}
                          />
                          <span
                            className={`text-[11px] leading-tight ${
                              done ? 'font-medium text-[#1C1917]' : 'text-[#78716C]'
                            }`}
                          >
                            {STATUS_LABELS[step]}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Items */}
                <ul className="space-y-2 text-xs text-[#57534E] pb-4 border-b border-[#F3F1ED]">
                  {order.items.map((item) => (
                    <li key={item.dish_id} className="flex items-center justify-between gap-3 tabular-nums">
                      <span className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={getDishImage(item.dish_name)}
                          alt={item.dish_name}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-md object-cover bg-[#EAE6DE] shrink-0"
                        />
                        <span className="text-[#1C1917] font-medium truncate">
                          {item.quantity}× {item.dish_name}
                        </span>
                      </span>
                      <span className="font-mono text-[#1C1917] shrink-0">₹{item.line_total}</span>
                    </li>
                  ))}
                </ul>

                {/* Actions */}
                <div className="pt-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-[#78716C]">
                    Latest: {order.history[order.history.length - 1]?.note}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {!isCancelled && !isDelivered && (
                      <button
                        type="button"
                        disabled={busyOrderId === order.order_id}
                        onClick={() => onAdvance(order.order_id)}
                        className="px-3 py-1.5 text-xs font-medium text-[#1C1917] bg-[#F3F1ED] hover:bg-[#E8E5DF] rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <FastForward className="w-3.5 h-3.5" />
                        Advance stage
                      </button>
                    )}
                    {canCancel && (
                      <button
                        type="button"
                        disabled={busyOrderId === order.order_id}
                        onClick={() => onCancel(order.order_id)}
                        className="px-3 py-1.5 text-xs font-medium text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        Cancel order
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyOrderId === order.order_id}
                      onClick={() => onReorder(order)}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-[#1C1917] hover:bg-[#332E2A] rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Order again
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
