import {
  ChevronDown,
  ChevronRight,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldAlert,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  Cart,
  ChatDishPreview,
  ChatMessage,
  Order,
  OrderConfirmation,
  ToolCallTrace,
  UserProfile,
} from '../shared/types';
import { HERO_FOOD_IMAGE, formatDietLabel, formatSpiceLabel, getDishImage } from '../utils/media';
import { CartPanel } from './CartPanel';

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

interface GenieViewProps {
  user: UserProfile;
  messages: ChatMessage[];
  streamingText: string;
  streamingTools: ToolCallTrace[];
  streamingDishes: ChatDishPreview[];
  streamingNotices: string[];
  sending: boolean;
  error: string;
  contextLabel: string;
  prompts: string[];
  cart: Cart | null;
  preview: OrderConfirmation | null;
  onSendMessage: (text: string) => Promise<void>;
  onResetChat: () => Promise<void>;
  onQuickAddDish: (dishId: string) => Promise<void>;
  onUpdateCartQty: (dishId: string, qty: number) => Promise<void>;
  onClearCart: () => Promise<void>;
  onPreviewOrder: () => Promise<void>;
  onPlaceOrder: (confirmationId: string, highValueConfirmed: boolean) => Promise<void>;
  onDismissPreview: () => void;
  onOpenProfile: () => void;
  onOpenOrders: () => void;
  cartBusy: boolean;
}

function ToolTraceAccordion({ traces }: { traces: ToolCallTrace[] }) {
  const [open, setOpen] = useState(false);
  if (!traces || traces.length === 0) return null;
  const blockedCount = traces.filter((t) => t.blocked_by_guardrail).length;

  return (
    <div className="mt-2.5 border-t border-[#E8E5DF] pt-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 text-xs font-medium text-[#57534E] hover:text-[#1C1917] cursor-pointer"
      >
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        <span>
          {traces.length} MCP tool call{traces.length === 1 ? '' : 's'}
          {blockedCount > 0 ? ` · ${blockedCount} guardrail block${blockedCount === 1 ? '' : 's'}` : ''}
        </span>
      </button>
      {open && (
        <ul className="mt-2 space-y-1.5">
          {traces.map((t) => (
            <li
              key={t.id}
              className="rounded-md bg-[#FAF9F7] border border-[#E8E5DF] px-2.5 py-2 text-[11px]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-medium text-[#1C1917]">{t.tool}</span>
                <span
                  className={`font-mono tabular-nums ${
                    t.blocked_by_guardrail
                      ? 'text-[#B91C1C]'
                      : t.ok
                        ? 'text-[#15803D]'
                        : 'text-[#B45309]'
                  }`}
                >
                  {t.blocked_by_guardrail ? 'blocked' : t.ok ? 'ok' : 'err'} · {t.duration_ms}ms
                </span>
              </div>
              <p className="text-[#57534E] mt-0.5 leading-snug">{t.result_summary}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function renderFormattedText(text: string) {
  const parts = text.split(/(\*\*[^*\n]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-[#1C1917]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}

function ChatDishCards({
  dishes,
  onAdd,
  disabled,
}: {
  dishes: ChatDishPreview[];
  onAdd: (dishId: string) => Promise<void>;
  disabled: boolean;
}) {
  if (!dishes || dishes.length === 0) return null;
  return (
    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
      {dishes.map((d) => (
        <div
          key={d.dish_id}
          className="bg-white border border-[#E8E5DF] rounded-lg overflow-hidden flex items-center gap-3 p-2"
        >
          <img
            src={getDishImage(d.name, d.cuisine)}
            alt={d.name}
            referrerPolicy="no-referrer"
            className="w-16 h-16 rounded-md object-cover bg-[#EAE6DE] shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[#1C1917] truncate">{d.name}</p>
            <p className="text-[11px] text-[#57534E] truncate mt-0.5">{d.restaurant_name}</p>
            <div className="flex items-center justify-between gap-2 mt-1.5">
              <span className="font-mono text-[11px] text-[#1C1917] tabular-nums">
                ₹{d.price}
                <span className="text-[#78716C] font-sans"> · {formatSpiceLabel(d.spice_level)}</span>
              </span>
              <button
                type="button"
                disabled={disabled}
                onClick={() => onAdd(d.dish_id)}
                className="px-2 py-1 text-[11px] font-medium rounded bg-[#1C1917] text-white hover:bg-[#D9480F] transition-colors cursor-pointer disabled:opacity-50 shrink-0"
              >
                {d.in_cart ? 'Add +1' : 'Add'}
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function GenieView({
  user,
  messages,
  streamingText,
  streamingTools,
  streamingDishes,
  streamingNotices,
  sending,
  error,
  contextLabel,
  prompts,
  cart,
  preview,
  onSendMessage,
  onResetChat,
  onQuickAddDish,
  onUpdateCartQty,
  onClearCart,
  onPreviewOrder,
  onPlaceOrder,
  onDismissPreview,
  onOpenProfile,
  onOpenOrders,
  cartBusy,
}: GenieViewProps) {
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const lastSpokenIdRef = useRef<string | null>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, streamingText, streamingTools.length, streamingDishes.length]);

  useEffect(() => {
    if (!ttsEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const latest = [...messages].reverse().find((m) => m.role === 'assistant');
    if (latest && latest.id !== lastSpokenIdRef.current) {
      lastSpokenIdRef.current = latest.id;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(latest.text.slice(0, 320));
      utter.lang = 'en-IN';
      window.speechSynthesis.speak(utter);
    }
  }, [messages, ttsEnabled]);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setInput('');
    await onSendMessage(trimmed);
  };

  const toggleVoiceInput = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      setVoiceNote('Voice dictation is not supported in this browser.');
      return;
    }
    setVoiceNote('');
    const rec = new Rec();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => {
      setListening(false);
      setVoiceNote('Could not capture audio. Check microphone permissions.');
    };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const latestOrderInMessages = (order: Order | null | undefined) =>
    order ? (
      <div className="mt-2.5 p-3 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#166534] flex items-center justify-between gap-3">
        <div>
          <span className="font-mono font-semibold">{order.order_id}</span>
          <span className="mx-1.5" aria-hidden="true">·</span>
          <span>{order.status}</span>
          <span className="mx-1.5" aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">₹{order.total}</span>
        </div>
        <button
          type="button"
          onClick={onOpenOrders}
          className="font-medium underline cursor-pointer whitespace-nowrap"
        >
          Track live
        </button>
      </div>
    ) : null;

  return (
    <div className="max-w-[1380px] mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
      {/* Main Genie Conversation Column */}
      <div className="min-w-0 flex flex-col gap-5">
        {/* Compact editorial hero header when conversation is empty, slim bar once active */}
        {messages.length === 0 ? (
          <section className="bg-white border border-[#E8E5DF] rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] items-stretch">
            <div className="p-6 sm:p-7 flex flex-col justify-between gap-4">
              <div>
                <p className="text-xs text-[#57534E]">
                  {contextLabel}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#1C1917] mt-1.5 text-balance">
                  Tell Genie what you feel like eating.
                </h1>
                <p className="text-sm text-[#57534E] mt-2 leading-relaxed max-w-md">
                  Every order runs through Twiggy’s live MCP tools with your diet, allergens, ETA, and confirmation rules enforced in code.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#57534E]">
                <span>{user.city}</span>
                <span aria-hidden="true">·</span>
                <span>{formatDietLabel(user.diet)}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {user.allergens.length > 0
                    ? `No ${user.allergens.join(', ')}`
                    : 'No allergen blocks'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">₹{user.budget} default</span>
                <button
                  type="button"
                  onClick={onOpenProfile}
                  className="ml-1 text-[#D9480F] hover:underline font-medium cursor-pointer"
                >
                  Edit
                </button>
              </div>
            </div>
            <div className="relative min-h-[180px] bg-[#EAE6DE] overflow-hidden">
              <img
                src={HERO_FOOD_IMAGE}
                alt="Editorial spread of masala dosa, saffron biryani, chutney, and spiced curry"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </section>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E8E5DF]">
            <div className="text-xs text-[#57534E] flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-[#1C1917]">Genie</span>
              <span aria-hidden="true">·</span>
              <span>{user.city}</span>
              <span aria-hidden="true">·</span>
              <span>{formatDietLabel(user.diet)}</span>
              <span aria-hidden="true">·</span>
              <span>
                {user.allergens.length > 0
                  ? `Blocked: ${user.allergens.join(', ')}`
                  : 'No allergen blocks'}
              </span>
              <button
                type="button"
                onClick={onOpenProfile}
                className="text-[#D9480F] hover:underline font-medium cursor-pointer"
              >
                Edit profile
              </button>
            </div>
            <button
              type="button"
              onClick={onResetChat}
              className="flex items-center gap-1.5 text-xs font-medium text-[#57534E] hover:text-[#1C1917] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              New chat
            </button>
          </div>
        )}

        {/* Chat transcript */}
        <section
          aria-label="Conversation with Genie"
          className="bg-white border border-[#E8E5DF] rounded-xl flex flex-col min-h-[420px]"
        >
          <div className="flex-1 p-5 sm:p-6 space-y-5 overflow-y-auto thin-scroll max-h-[540px]">
            {messages.length === 0 && !sending && (
              <div className="space-y-3">
                <p className="text-xs font-medium text-[#57534E]">Try asking</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {prompts.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => onSendMessage(p)}
                      className="text-left p-3.5 rounded-lg border border-[#E8E5DF] hover:border-[#1C1917] bg-[#FAF9F7]/60 hover:bg-white transition-colors text-sm text-[#1C1917] leading-snug cursor-pointer"
                    >
                      {p}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-[#78716C] pt-1">
                  Supports multi-turn edits (&ldquo;make it two&rdquo;, &ldquo;swap for something milder&rdquo;), Hinglish, and voice input.
                </p>
              </div>
            )}

            {messages.map((m) => {
              if (m.role === 'system_event') {
                return (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-3 py-2 px-3 rounded-lg bg-[#FAF9F7] border border-[#E8E5DF] text-xs text-[#57534E]"
                  >
                    <span>Live order update: {m.text}</span>
                    <button
                      type="button"
                      onClick={onOpenOrders}
                      className="text-[#D9480F] hover:underline font-medium whitespace-nowrap cursor-pointer"
                    >
                      View
                    </button>
                  </div>
                );
              }

              if (m.role === 'user') {
                return (
                  <div key={m.id} className="flex justify-end">
                    <div className="max-w-[82%] bg-[#1C1917] text-white px-4 py-2.5 rounded-2xl rounded-tr-sm text-sm leading-relaxed">
                      {m.text}
                    </div>
                  </div>
                );
              }

              return (
                <div key={m.id} className="flex justify-start">
                  <div className="max-w-[92%] sm:max-w-[85%] bg-[#FAF9F7] border border-[#E8E5DF] px-4 py-3.5 rounded-2xl rounded-tl-sm text-sm text-[#1C1917] leading-relaxed">
                    <div className="whitespace-pre-wrap">{renderFormattedText(m.text)}</div>

                    {m.referenced_dishes && m.referenced_dishes.length > 0 && (
                      <ChatDishCards
                        dishes={m.referenced_dishes}
                        onAdd={onQuickAddDish}
                        disabled={cartBusy || sending}
                      />
                    )}

                    {m.injection_notices && m.injection_notices.length > 0 && (
                      <div className="mt-2.5 p-2.5 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E] space-y-1">
                        {m.injection_notices.map((n, i) => (
                          <p key={i} className="flex items-start gap-1.5">
                            <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{n}</span>
                          </p>
                        ))}
                      </div>
                    )}

                    {latestOrderInMessages(m.order)}

                    {m.preview && !m.order && preview?.confirmation_id === m.preview.confirmation_id && (
                      <div className="mt-2.5 pt-2.5 border-t border-[#E8E5DF] flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-[#57534E]">
                          Preview <span className="font-mono text-[#1C1917]">{m.preview.confirmation_id}</span> · ₹{m.preview.total} · {m.preview.eta_minutes}m
                        </span>
                        {!m.preview.requires_high_value_confirm && (
                          <button
                            type="button"
                            disabled={sending}
                            onClick={() => onSendMessage('Yes, confirm and place the order')}
                            className="px-3 py-1.5 bg-[#D9480F] hover:bg-[#BF3D0B] text-white font-medium rounded-md cursor-pointer"
                          >
                            Reply &ldquo;Yes, confirm&rdquo;
                          </button>
                        )}
                      </div>
                    )}

                    {m.tool_calls && <ToolTraceAccordion traces={m.tool_calls} />}
                  </div>
                </div>
              );
            })}

            {sending && (
              <div className="flex justify-start">
                <div className="max-w-[90%] bg-[#FAF9F7] border border-[#E8E5DF] px-4 py-3.5 rounded-2xl rounded-tl-sm text-sm text-[#1C1917] leading-relaxed">
                  {streamingTools.length > 0 && (
                    <ul className="space-y-1 mb-2.5">
                      {streamingTools.map((t) => (
                        <li key={t.id} className="text-xs text-[#57534E] font-mono">
                          {t.tool} → {t.result_summary}
                        </li>
                      ))}
                    </ul>
                  )}
                  {streamingNotices.length > 0 && (
                    <div className="mb-2 p-2 rounded bg-[#FFFBEB] border border-[#FDE68A] text-xs text-[#92400E]">
                      {streamingNotices[0]}
                    </div>
                  )}
                  {streamingText ? (
                    <div className="whitespace-pre-wrap">{renderFormattedText(streamingText)}</div>
                  ) : (
                    <span className="text-xs text-[#78716C]">Checking menus and safety guardrails...</span>
                  )}
                  {streamingDishes.length > 0 && (
                    <ChatDishCards
                      dishes={streamingDishes}
                      onAdd={onQuickAddDish}
                      disabled={cartBusy || sending}
                    />
                  )}
                </div>
              </div>
            )}

            {error && (
              <div role="alert" className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
                {error}
              </div>
            )}

            <div ref={scrollEndRef} />
          </div>

          {/* Input composer */}
          <form onSubmit={handleSubmit} className="p-3.5 border-t border-[#E8E5DF] bg-[#FAF9F7]/50 rounded-b-xl">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleVoiceInput}
                aria-label={listening ? 'Stop voice dictation' : 'Start voice dictation'}
                className={`p-2.5 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                  listening
                    ? 'bg-[#FEF2F2] border-[#DC2626] text-[#B91C1C]'
                    : 'bg-white border-[#E8E5DF] text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTtsEnabled((v) => !v);
                  if (ttsEnabled && 'speechSynthesis' in window) window.speechSynthesis.cancel();
                }}
                aria-label={ttsEnabled ? 'Mute spoken replies' : 'Read replies aloud'}
                aria-pressed={ttsEnabled}
                className={`p-2.5 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                  ttsEnabled
                    ? 'bg-[#1C1917] border-[#1C1917] text-white'
                    : 'bg-white border-[#E8E5DF] text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                {ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Order food, modify your cart, or ask in Hinglish..."
                aria-label="Message Genie"
                disabled={sending}
                className="flex-1 min-w-0 px-3.5 py-2.5 text-sm bg-white border border-[#E8E5DF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D9480F] placeholder:text-[#78716C]"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                aria-label="Send message"
                className="px-4 py-2.5 bg-[#D9480F] hover:bg-[#BF3D0B] text-white text-sm font-medium rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </div>
            {voiceNote && <p className="text-[11px] text-[#B91C1C] mt-1.5">{voiceNote}</p>}
          </form>
        </section>
      </div>

      {/* Persistent Live Cart Sidebar */}
      <CartPanel
        cart={cart}
        preview={preview}
        onUpdateQty={onUpdateCartQty}
        onClearCart={onClearCart}
        onPreview={onPreviewOrder}
        onPlaceOrder={onPlaceOrder}
        onDismissPreview={onDismissPreview}
        busy={cartBusy || sending}
      />
    </div>
  );
}
