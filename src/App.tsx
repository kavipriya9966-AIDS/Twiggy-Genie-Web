import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthProfileModal } from './components/AuthProfileModal';
import { GenieView } from './components/GenieView';
import { GroupOrderView } from './components/GroupOrderView';
import { Header, type AppTab } from './components/Header';
import { McpEvalsView } from './components/McpEvalsView';
import { OrdersView } from './components/OrdersView';
import { RestaurantsView } from './components/RestaurantsView';
import type {
  Cart,
  ChatDishPreview,
  ChatMessage,
  Order,
  OrderConfirmation,
  ToolCallTrace,
  UserProfile,
} from './shared/types';
import { api, streamGenieChat, type AuthSession } from './utils/api';

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('genie');
  const [groupCode, setGroupCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('group');
  });

  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);
  const [accountOpen, setAccountOpen] = useState(false);

  const [cart, setCart] = useState<Cart | null>(null);
  const [preview, setPreview] = useState<OrderConfirmation | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [contextLabel, setContextLabel] = useState('');
  const [prompts, setPrompts] = useState<string[]>([]);

  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingTools, setStreamingTools] = useState<ToolCallTrace[]>([]);
  const [streamingDishes, setStreamingDishes] = useState<ChatDishPreview[]>([]);
  const [streamingNotices, setStreamingNotices] = useState<string[]>([]);
  const [chatError, setChatError] = useState('');
  const [cartBusy, setCartBusy] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const sseRef = useRef<EventSource | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3600);
  }, []);

  const hydrateUserData = useCallback(async (tok: string) => {
    const [hist, ord, sug] = await Promise.all([
      api.getGenieHistory(tok),
      api.getOrders(tok),
      api.getGenieSuggestions(tok),
    ]);
    setMessages(hist.messages);
    setCart(hist.cart);
    setOrders(ord.orders);
    setContextLabel(sug.context_label);
    setPrompts(sug.prompts);
    setPreview(null);
  }, []);

  // Auto-boot into Priya's seeded demo session so the workspace is immediately interactive
  useEffect(() => {
    let cancelled = false;
    api
      .demoLogin('priya')
      .then(async (session) => {
        if (cancelled) return;
        setToken(session.token);
        setUser(session.user);
        await hydrateUserData(session.token);
      })
      .catch(() => {
        if (!cancelled) setAccountOpen(true);
      })
      .finally(() => {
        if (!cancelled) setBooting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [hydrateUserData]);

  // Live SSE order status updates pushed into Orders AND Genie chat (G3)
  useEffect(() => {
    if (!token) return;
    sseRef.current?.close();
    const es = new EventSource(`/api/orders/stream?token=${encodeURIComponent(token)}`);
    sseRef.current = es;

    const handleOrderEvent = (ev: MessageEvent) => {
      try {
        const payload = JSON.parse(ev.data) as { order: Order; note: string; type: string };
        const incoming = payload.order;
        setOrders((prev) => {
          const exists = prev.some((o) => o.order_id === incoming.order_id);
          if (exists) {
            return prev.map((o) => (o.order_id === incoming.order_id ? incoming : o));
          }
          return [incoming, ...prev];
        });
        if (payload.type === 'order:updated') {
          setMessages((prev) => {
            const eventId = `live_${incoming.order_id}_${incoming.status}`;
            if (prev.some((m) => m.id === eventId)) return prev;
            return [
              ...prev,
              {
                id: eventId,
                role: 'system_event',
                text: `${incoming.order_id} (${incoming.restaurant_name}) → ${incoming.status.replaceAll('_', ' ')}: ${payload.note}`,
                created_at: new Date().toISOString(),
                meta: { order_id: incoming.order_id, status: incoming.status },
              },
            ];
          });
        }
      } catch {
        // ignore malformed keepalive
      }
    };

    es.addEventListener('order:created', handleOrderEvent);
    es.addEventListener('order:updated', handleOrderEvent);

    return () => {
      es.close();
      sseRef.current = null;
    };
  }, [token]);

  const handleAuthChange = async (session: AuthSession) => {
    setToken(session.token);
    setUser(session.user);
    setChatError('');
    await hydrateUserData(session.token);
    showToast(`Signed in as ${session.user.name} (${session.user.city} · ${session.user.diet})`);
  };

  const handleProfileUpdate = async (updated: UserProfile) => {
    setUser(updated);
    if (token) {
      const sug = await api.getGenieSuggestions(token);
      setContextLabel(sug.context_label);
      setPrompts(sug.prompts);
    }
  };

  const handleSendMessage = async (text: string) => {
    if (!token || sending) return;
    setChatError('');
    setSending(true);
    setStreamingText('');
    setStreamingTools([]);
    setStreamingDishes([]);
    setStreamingNotices([]);

    const tempUser: ChatMessage = {
      id: `local_${Date.now()}`,
      role: 'user',
      text,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUser]);

    try {
      await streamGenieChat(token, text, preview?.confirmation_id ?? null, {
        onDelta: (chunk) => setStreamingText((prev) => prev + chunk),
        onToolCall: (trace) => setStreamingTools((prev) => [...prev, trace]),
        onCart: (nextCart) => setCart(nextCart),
        onPreview: (nextPreview) => setPreview(nextPreview),
        onOrder: (order) => {
          setOrders((prev) => [order, ...prev.filter((o) => o.order_id !== order.order_id)]);
          setPreview(null);
          showToast(`Order ${order.order_id} placed`);
        },
        onDishes: (dishes) => setStreamingDishes(dishes),
        onInjectionNotice: (notice) =>
          setStreamingNotices((prev) => (prev.includes(notice) ? prev : [...prev, notice])),
        onDone: ({ message, cart: finalCart }) => {
          setMessages((prev) => [...prev, message]);
          setCart(finalCart);
          setStreamingText('');
          setStreamingTools([]);
          setStreamingDishes([]);
          setStreamingNotices([]);
        },
        onError: (errMsg) => setChatError(errMsg),
      });
    } finally {
      setSending(false);
    }
  };

  const handleResetChat = async () => {
    if (!token) return;
    await api.resetGenie(token);
    setMessages([]);
    setPreview(null);
    setChatError('');
  };

  const handleUpdateCartQty = async (dishId: string, qty: number) => {
    if (!token) return;
    setCartBusy(true);
    try {
      const res = await api.updateCartItem(token, dishId, qty);
      setCart(res.cart);
      setPreview(null); // cart changed -> old preview invalid
    } finally {
      setCartBusy(false);
    }
  };

  const handleClearCart = async () => {
    if (!token) return;
    setCartBusy(true);
    try {
      const res = await api.clearCart(token);
      setCart(res.cart);
      setPreview(null);
    } finally {
      setCartBusy(false);
    }
  };

  const handlePreviewOrder = async () => {
    if (!token) return;
    setCartBusy(true);
    setChatError('');
    try {
      const res = await api.previewOrder(token);
      setPreview(res.confirmation);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to preview order');
    } finally {
      setCartBusy(false);
    }
  };

  const handleQuickAddDish = async (dishId: string) => {
    if (!token) return;
    setCartBusy(true);
    try {
      const { cart: nextCart } = await api.addToCart(token, dishId, 1, false);
      setCart(nextCart);
      setPreview(null);
      showToast(`Added to cart · ₹${nextCart.total}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to add item');
    } finally {
      setCartBusy(false);
    }
  };

  const handlePlaceOrder = async (confirmationId: string, highValueConfirmed: boolean) => {
    if (!token) return;
    setCartBusy(true);
    try {
      const { order } = await api.placeOrder(token, confirmationId, highValueConfirmed);
      setOrders((prev) => [order, ...prev.filter((o) => o.order_id !== order.order_id)]);
      setPreview(null);
      const { cart: nextCart } = await api.getCart(token);
      setCart(nextCart);
      setActiveTab('orders');
      showToast(`Order ${order.order_id} placed — tracking live`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to place order');
    } finally {
      setCartBusy(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    if (!token) return;
    setBusyOrderId(orderId);
    try {
      const { order } = await api.cancelOrder(token, orderId);
      setOrders((prev) => prev.map((o) => (o.order_id === order.order_id ? order : o)));
      showToast(`Order ${orderId} cancelled`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cannot cancel order');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleAdvanceOrder = async (orderId: string) => {
    if (!token) return;
    setBusyOrderId(orderId);
    try {
      const { order } = await api.advanceOrder(token, orderId);
      setOrders((prev) => prev.map((o) => (o.order_id === order.order_id ? order : o)));
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleReorder = async (order: Order) => {
    if (!token) return;
    setBusyOrderId(order.order_id);
    try {
      await api.clearCart(token);
      let latestCart: Cart | null = null;
      for (const item of order.items) {
        const res = await api.addToCart(token, item.dish_id, item.quantity, true);
        latestCart = res.cart;
      }
      if (latestCart) setCart(latestCart);
      setPreview(null);
      setActiveTab('genie');
      showToast(`Added ${order.restaurant_name} items to cart`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Reorder blocked by guardrail');
    } finally {
      setBusyOrderId(null);
    }
  };

  const cartCount = (cart?.items ?? []).reduce((s, i) => s + i.quantity, 0);
  const activeOrderCount = orders.filter(
    (o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED'
  ).length;

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F7] text-[#1C1917]">
      <Header
        activeTab={activeTab}
        onTabChange={(t) => {
          setGroupCode(null);
          setActiveTab(t);
        }}
        user={user}
        cartCount={cartCount}
        activeOrderCount={activeOrderCount}
        onOpenAccount={() => setAccountOpen(true)}
      />

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-40 px-4 py-2.5 bg-[#1C1917] text-white text-xs font-medium rounded-lg shadow-lg"
        >
          {toast}
        </div>
      )}

      <main className="flex-1">
        {booting || !user || !token ? (
          <div className="max-w-[1380px] mx-auto px-6 py-20 text-sm text-[#57534E]">
            Loading Twiggy workspace...
          </div>
        ) : groupCode ? (
          <GroupOrderView
            code={groupCode}
            token={token}
            userName={user.name}
            onBack={() => {
              setGroupCode(null);
              window.history.replaceState({}, '', '/');
            }}
            onImportedToCart={(nextCart, blocked) => {
              setCart(nextCart);
              setGroupCode(null);
              setActiveTab('genie');
              window.history.replaceState({}, '', '/');
              showToast(
                blocked.length > 0
                  ? `Imported group cart (${blocked.length} blocked by guardrails)`
                  : 'Imported group basket into your cart'
              );
            }}
          />
        ) : activeTab === 'genie' ? (
          <GenieView
            user={user}
            messages={messages}
            streamingText={streamingText}
            streamingTools={streamingTools}
            streamingDishes={streamingDishes}
            streamingNotices={streamingNotices}
            sending={sending}
            error={chatError}
            contextLabel={contextLabel}
            prompts={prompts}
            cart={cart}
            preview={preview}
            onSendMessage={handleSendMessage}
            onResetChat={handleResetChat}
            onQuickAddDish={handleQuickAddDish}
            onUpdateCartQty={handleUpdateCartQty}
            onClearCart={handleClearCart}
            onPreviewOrder={handlePreviewOrder}
            onPlaceOrder={handlePlaceOrder}
            onDismissPreview={() => setPreview(null)}
            onOpenProfile={() => setAccountOpen(true)}
            onOpenOrders={() => setActiveTab('orders')}
            cartBusy={cartBusy}
          />
        ) : activeTab === 'restaurants' ? (
          <RestaurantsView
            token={token}
            user={user}
            onCartUpdate={(nextCart) => {
              setCart(nextCart);
              setPreview(null);
              showToast(`Cart updated · ₹${nextCart.total}`);
            }}
            onOpenGroupOrder={(code) => {
              setGroupCode(code);
              window.history.replaceState({}, '', `/?group=${code}`);
            }}
          />
        ) : activeTab === 'orders' ? (
          <OrdersView
            orders={orders}
            onCancel={handleCancelOrder}
            onAdvance={handleAdvanceOrder}
            onReorder={handleReorder}
            busyOrderId={busyOrderId}
          />
        ) : (
          <McpEvalsView />
        )}
      </main>

      <AuthProfileModal
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        user={user}
        token={token}
        onAuthChange={handleAuthChange}
        onProfileUpdate={handleProfileUpdate}
      />
    </div>
  );
}
