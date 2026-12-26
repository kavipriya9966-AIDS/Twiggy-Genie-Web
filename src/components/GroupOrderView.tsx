import { ArrowLeft, Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Cart, DishWithSafety, GroupOrder } from '../shared/types';
import { api } from '../utils/api';
import { getDishImage } from '../utils/media';

interface GroupOrderViewProps {
  code: string;
  token: string | null;
  userName: string;
  onBack: () => void;
  onImportedToCart: (cart: Cart, blocked: string[]) => void;
}

export function GroupOrderView({
  code,
  token,
  userName,
  onBack,
  onImportedToCart,
}: GroupOrderViewProps) {
  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [dishes, setDishes] = useState<DishWithSafety[]>([]);
  const [participantName, setParticipantName] = useState(userName || '');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const shareUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/?group=${code}` : `/?group=${code}`;

  useEffect(() => {
    api
      .getGroupOrder(code)
      .then((res) => {
        setGroup(res.group);
        setDishes(res.dishes);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Group order not found.'));
  }, [code]);

  const handleAdd = async (dishId: string) => {
    setError('');
    try {
      const res = await api.addGroupItem(code, participantName || 'Friend', dishId, 1);
      setGroup(res.group);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add item.');
    }
  };

  const handleImport = async () => {
    if (!token) return;
    setError('');
    try {
      const res = await api.checkoutGroupOrder(token, code);
      onImportedToCart(res.cart, res.blocked);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Only the host can import group items.');
    }
  };

  return (
    <div className="max-w-[1040px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1.5 text-sm font-medium text-[#57534E] hover:text-[#1C1917] cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Twiggy
      </button>

      {error && (
        <div role="alert" className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
          {error}
        </div>
      )}

      {group && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
          <div className="bg-white border border-[#E8E5DF] rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#E8E5DF]">
              <div>
                <p className="text-xs text-[#57534E] font-mono">Group code {group.code}</p>
                <h1 className="font-display text-2xl font-semibold text-[#1C1917] mt-0.5">
                  {group.restaurant_name}
                </h1>
                <p className="text-xs text-[#57534E] mt-1">
                  Hosted by {group.host_name} · {group.city} · {group.participants.length} participant{group.participants.length === 1 ? '' : 's'}
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(shareUrl);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="px-3 py-1.5 text-xs font-medium text-[#1C1917] bg-[#F3F1ED] hover:bg-[#E8E5DF] rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Link copied' : 'Copy share link'}
              </button>
            </div>

            <div>
              <label htmlFor="group-friend-name" className="block text-xs font-medium text-[#1C1917] mb-1">
                Your name on this group cart
              </label>
              <input
                id="group-friend-name"
                type="text"
                value={participantName}
                onChange={(e) => setParticipantName(e.target.value)}
                placeholder="e.g. Rohan"
                className="w-full sm:w-64 px-3 py-2 text-sm border border-[#E8E5DF] rounded-lg"
              />
            </div>

            <div className="divide-y divide-[#F3F1ED]">
              {dishes.slice(0, 14).map((d) => (
                <div key={d.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={getDishImage(d.name)}
                      alt={d.name}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-md object-cover bg-[#EAE6DE] shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#1C1917] truncate">{d.name}</p>
                      <p className="text-xs text-[#57534E] tabular-nums">
                        {d.veg_type} · ₹{d.price}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={group.status !== 'open'}
                    onClick={() => handleAdd(d.id)}
                    className="px-3 py-1.5 text-xs font-medium bg-[#1C1917] text-white rounded-lg hover:bg-[#D9480F] cursor-pointer disabled:opacity-40"
                  >
                    Add
                  </button>
                </div>
              ))}
            </div>
          </div>

          <aside className="bg-white border border-[#E8E5DF] rounded-xl p-5 space-y-4">
            <h2 className="font-display text-base font-semibold text-[#1C1917]">Group Basket</h2>
            {group.items.length === 0 ? (
              <p className="text-xs text-[#78716C]">No items added yet.</p>
            ) : (
              <ul className="divide-y divide-[#F3F1ED] text-xs">
                {group.items.map((item, idx) => (
                  <li key={`${item.dish_id}-${idx}`} className="py-2 flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={getDishImage(item.dish_name)}
                        alt={item.dish_name}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-md object-cover bg-[#EAE6DE] shrink-0"
                      />
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-[#1C1917]">
                          {item.quantity}× {item.dish_name}
                        </span>
                        <span className="block text-[11px] text-[#78716C]">by {item.added_by}</span>
                      </span>
                    </div>
                    <span className="font-mono tabular-nums text-[#1C1917] shrink-0">₹{item.line_total}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="pt-3 border-t border-[#E8E5DF] flex justify-between text-sm font-semibold text-[#1C1917]">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">₹{group.subtotal}</span>
            </div>
            {token && group.status === 'open' && group.items.length > 0 && (
              <button
                type="button"
                onClick={handleImport}
                className="w-full py-2.5 text-sm font-medium text-white bg-[#D9480F] hover:bg-[#BF3D0B] rounded-lg cursor-pointer"
              >
                Import into my cart
              </button>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
