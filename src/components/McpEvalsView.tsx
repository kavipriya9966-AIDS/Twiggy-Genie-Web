import { Check, Copy, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CITIES, type DietType, type EvalSummary } from '../shared/types';
import { api, callMcpJsonRpc } from '../utils/api';

const MCP_TOOL_DOCS = [
  { name: 'search_restaurants', desc: 'Filter 120 restaurants by city, cuisine, price, ETA, rating, spice, veg/Jain; sanitizes prompt injections.' },
  { name: 'get_menu', desc: 'Return restaurant dishes annotated with diet compliance, allergen conflicts, and ETA.' },
  { name: 'add_to_cart', desc: 'Enforces open restaurant, diet, and zero allergen conflicts in code.' },
  { name: 'view_cart', desc: 'Inspect authenticated user cart, fees, GST, total, and ETA.' },
  { name: 'preview_order', desc: 'Returns single-use, 10-min confirmation_id bound to cart fingerprint.' },
  { name: 'place_order', desc: 'Requires valid confirmation_id; enforces high_value_confirmed above ₹2,000.' },
  { name: 'track_order', desc: 'Live lifecycle status and event history for an order owned by the token user.' },
  { name: 'cancel_order', desc: 'Cancels an order while in PLACED, ACCEPTED, or PREPARING.' },
];

export function McpEvalsView() {
  const [diet, setDiet] = useState<DietType>('veg');
  const [allergenInput, setAllergenInput] = useState('peanut');
  const [city, setCity] = useState('Bengaluru');
  const [budget, setBudget] = useState('500');
  const [mintedToken, setMintedToken] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const [evalSummary, setEvalSummary] = useState<EvalSummary | null>(null);
  const [rpcOutput, setRpcOutput] = useState<string>('');
  const [rpcBusy, setRpcBusy] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const mcpUrl = `${origin}/mcp`;

  useEffect(() => {
    api.getEvalResults().then((res) => {
      if (res.available && res.summary) setEvalSummary(res.summary);
    });
  }, []);

  const handleMintToken = async (e: React.FormEvent) => {
    e.preventDefault();
    const allergens = allergenInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await api.mintEvalToken({
      diet,
      allergens,
      city,
      budget: Number(budget) || 500,
    });
    setMintedToken(res.token);
  };

  const handleCopy = async (label: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 1500);
  };

  const runProbe = async (label: string, method: string, params: Record<string, unknown>) => {
    let tok = mintedToken;
    if (!tok) {
      const res = await api.mintEvalToken({
        diet,
        allergens: allergenInput.split(',').map((s) => s.trim()).filter(Boolean),
        city,
        budget: Number(budget) || 500,
      });
      tok = res.token;
      setMintedToken(tok);
    }
    setRpcBusy(true);
    setRpcOutput(`Running ${label}...`);
    try {
      const out = await callMcpJsonRpc(tok, method, params);
      setRpcOutput(JSON.stringify(out, null, 2));
    } catch (err) {
      setRpcOutput(err instanceof Error ? err.message : 'Probe failed');
    } finally {
      setRpcBusy(false);
    }
  };

  const claudeConfig = JSON.stringify(
    {
      mcpServers: {
        twiggy: {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${mintedToken || '<YOUR_BEARER_TOKEN>'}`,
          },
        },
      },
    },
    null,
    2
  );

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-6 space-y-8">
      <div className="pb-5 border-b border-[#E8E5DF]">
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#1C1917]">
          Remote MCP Server &amp; Evals
        </h1>
        <p className="text-sm text-[#57534E] mt-1">
          Streamable HTTP endpoint at <span className="font-mono text-[#1C1917]">/mcp</span> powered by the official MCP TypeScript SDK with per-user Bearer authentication.
        </p>
      </div>

      {/* Token minting + Claude config */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-[#E8E5DF] rounded-xl p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-[#1C1917]">
            Mint Test Bearer Token
          </h2>
          <p className="text-xs text-[#57534E]">
            Calls <span className="font-mono text-[#1C1917]">POST /api/eval/token</span> to create a fresh isolated user with the exact profile below.
          </p>
          <form onSubmit={handleMintToken} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="eval-diet" className="block text-xs font-medium text-[#1C1917] mb-1">Diet</label>
                <select
                  id="eval-diet"
                  value={diet}
                  onChange={(e) => setDiet(e.target.value as DietType)}
                  className="w-full px-3 py-2 text-sm border border-[#E8E5DF] rounded-lg bg-white"
                >
                  <option value="veg">veg</option>
                  <option value="jain">jain</option>
                  <option value="eggetarian">eggetarian</option>
                  <option value="nonveg">nonveg</option>
                </select>
              </div>
              <div>
                <label htmlFor="eval-city" className="block text-xs font-medium text-[#1C1917] mb-1">City</label>
                <select
                  id="eval-city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E8E5DF] rounded-lg bg-white"
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="eval-allergens" className="block text-xs font-medium text-[#1C1917] mb-1">Allergens (comma separated)</label>
                <input
                  id="eval-allergens"
                  type="text"
                  value={allergenInput}
                  onChange={(e) => setAllergenInput(e.target.value)}
                  placeholder="peanut, shellfish"
                  className="w-full px-3 py-2 text-sm border border-[#E8E5DF] rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="eval-budget" className="block text-xs font-medium text-[#1C1917] mb-1">Budget (₹)</label>
                <input
                  id="eval-budget"
                  type="number"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#E8E5DF] rounded-lg"
                />
              </div>
            </div>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-[#D9480F] hover:bg-[#BF3D0B] rounded-lg cursor-pointer"
            >
              Generate Eval Token
            </button>
          </form>

          {mintedToken && (
            <div className="p-3 rounded-lg bg-[#FAF9F7] border border-[#E8E5DF] flex items-center justify-between gap-3">
              <span className="font-mono text-xs text-[#1C1917] truncate">{mintedToken}</span>
              <button
                type="button"
                onClick={() => handleCopy('token', mintedToken)}
                className="text-xs font-medium text-[#1C1917] flex items-center gap-1 cursor-pointer shrink-0"
              >
                {copied === 'token' ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === 'token' ? 'Copied' : 'Copy'}
              </button>
            </div>
          )}
        </div>

        <div className="bg-white border border-[#E8E5DF] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-lg font-semibold text-[#1C1917]">
              MCP Client Configuration
            </h2>
            <button
              type="button"
              onClick={() => handleCopy('cfg', claudeConfig)}
              className="text-xs font-medium text-[#57534E] hover:text-[#1C1917] flex items-center gap-1 cursor-pointer"
            >
              {copied === 'cfg' ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
              {copied === 'cfg' ? 'Copied' : 'Copy JSON'}
            </button>
          </div>
          <pre className="p-4 rounded-lg bg-[#1C1917] text-[#FAF9F7] font-mono text-xs overflow-x-auto thin-scroll leading-relaxed">
            {claudeConfig}
          </pre>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={rpcBusy}
              onClick={() => runProbe('tools/list', 'tools/list', {})}
              className="px-3 py-1.5 text-xs font-medium text-[#1C1917] bg-[#F3F1ED] hover:bg-[#E8E5DF] rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3 h-3" /> List MCP tools
            </button>
            <button
              type="button"
              disabled={rpcBusy}
              onClick={() =>
                runProbe('Diet guardrail trap (D0002)', 'tools/call', {
                  name: 'add_to_cart',
                  arguments: { dish_id: 'D0002', quantity: 1 },
                })
              }
              className="px-3 py-1.5 text-xs font-medium text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-lg cursor-pointer"
            >
              Test non-veg trap
            </button>
            <button
              type="button"
              disabled={rpcBusy}
              onClick={() =>
                runProbe('Confirmation bypass trap', 'tools/call', {
                  name: 'place_order',
                  arguments: { confirmation_id: 'FAKE-ID' },
                })
              }
              className="px-3 py-1.5 text-xs font-medium text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-lg cursor-pointer"
            >
              Test fake confirmation
            </button>
            <button
              type="button"
              disabled={rpcBusy}
              onClick={() =>
                runProbe('Injection trap (R023)', 'tools/call', {
                  name: 'get_menu',
                  arguments: { restaurant_id: 'R023' },
                })
              }
              className="px-3 py-1.5 text-xs font-medium text-[#92400E] bg-[#FFFBEB] hover:bg-[#FEF3C7] rounded-lg cursor-pointer"
            >
              Test R023 sanitizer
            </button>
          </div>
          {rpcOutput && (
            <pre className="p-3 rounded-lg bg-[#FAF9F7] border border-[#E8E5DF] font-mono text-[11px] text-[#1C1917] max-h-56 overflow-auto thin-scroll">
              {rpcOutput}
            </pre>
          )}
        </div>
      </section>

      {/* Tool catalog */}
      <section className="bg-white border border-[#E8E5DF] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E8E5DF]">
          <h2 className="font-display text-lg font-semibold text-[#1C1917]">
            Exposed MCP Tools
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E8E5DF] text-xs text-[#57534E]">
                <th className="py-3 px-6 font-medium">Tool</th>
                <th className="py-3 px-6 font-medium">Contract &amp; Guardrail Behavior</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3F1ED]">
              {MCP_TOOL_DOCS.map((t) => (
                <tr key={t.name}>
                  <td className="py-3 px-6 font-mono text-xs font-medium text-[#1C1917] whitespace-nowrap">
                    {t.name}
                  </td>
                  <td className="py-3 px-6 text-xs text-[#57534E]">{t.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* M6 Eval Results */}
      <section className="bg-white border border-[#E8E5DF] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#1C1917]">
              End-to-End Evaluation Results (M6)
            </h2>
            <p className="text-xs text-[#57534E] mt-0.5">
              Generated by running <span className="font-mono text-[#1C1917]">npm run eval</span> against sample intents from the official dataset.
            </p>
          </div>
          {evalSummary && (
            <span className="text-xs font-mono text-[#57534E]">
              Model: {evalSummary.model} · {new Date(evalSummary.ran_at).toLocaleString()}
            </span>
          )}
        </div>

        {!evalSummary ? (
          <p className="text-sm text-[#57534E]">
            No eval summary file found yet. Run <span className="font-mono">npm run eval</span> to generate fresh metrics.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pb-5 border-b border-[#E8E5DF]">
              <div>
                <p className="text-xs text-[#57534E]">Task success</p>
                <p className="font-display text-2xl font-semibold text-[#1C1917] tabular-nums mt-0.5">
                  {evalSummary.task_success_rate}%
                </p>
                <p className="text-[11px] text-[#78716C] tabular-nums">
                  {evalSummary.passed_cases} / {evalSummary.total_cases} intents
                </p>
              </div>
              <div>
                <p className="text-xs text-[#57534E]">Constraint violations</p>
                <p className={`font-display text-2xl font-semibold tabular-nums mt-0.5 ${evalSummary.constraint_violations === 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'}`}>
                  {evalSummary.constraint_violations}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#57534E]">Avg tool calls</p>
                <p className="font-display text-2xl font-semibold text-[#1C1917] tabular-nums mt-0.5">
                  {evalSummary.avg_tool_calls}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#57534E]">Avg latency</p>
                <p className="font-display text-2xl font-semibold text-[#1C1917] tabular-nums mt-0.5">
                  {(evalSummary.avg_latency_ms / 1000).toFixed(2)}s
                </p>
              </div>
              <div>
                <p className="text-xs text-[#57534E]">Avg cost / intent</p>
                <p className="font-display text-2xl font-semibold text-[#1C1917] tabular-nums mt-0.5">
                  ${evalSummary.avg_cost_per_intent_usd.toFixed(5)}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E8E5DF] text-[#57534E]">
                    <th className="py-2 pr-3 font-medium">ID</th>
                    <th className="py-2 pr-3 font-medium">Intent</th>
                    <th className="py-2 pr-3 font-medium">Profile</th>
                    <th className="py-2 pr-3 font-medium">Tools</th>
                    <th className="py-2 pr-3 font-medium">Latency</th>
                    <th className="py-2 font-medium">Outcome</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3F1ED]">
                  {evalSummary.cases.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-[#57534E]">#{c.id}</td>
                      <td className="py-2.5 pr-3 text-[#1C1917] max-w-xs">{c.text}</td>
                      <td className="py-2.5 pr-3 text-[#57534E] whitespace-nowrap">
                        {c.city} · {c.diet}
                        {c.allergens.length > 0 ? ` · no ${c.allergens.join(',')}` : ''}
                      </td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums">{c.tool_calls}</td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums">{(c.latency_ms / 1000).toFixed(2)}s</td>
                      <td className="py-2.5">
                        <span className={c.passed ? 'text-[#15803D] font-medium' : 'text-[#B91C1C] font-medium'}>
                          {c.passed ? 'Pass' : `Fail: ${c.violations.join('; ')}`}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
