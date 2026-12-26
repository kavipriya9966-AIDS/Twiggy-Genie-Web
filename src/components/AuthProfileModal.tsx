import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  ALL_ALLERGENS,
  CITIES,
  type DietType,
  type UserProfile,
} from '../shared/types';
import { api, type AuthSession } from '../utils/api';
import { formatDietLabel } from '../utils/media';

interface AuthProfileModalProps {
  open: boolean;
  onClose: () => void;
  user: UserProfile | null;
  token: string | null;
  onAuthChange: (session: AuthSession) => void;
  onProfileUpdate: (user: UserProfile) => void;
}

type ModalMode = 'profile' | 'login' | 'register';

export function AuthProfileModal({
  open,
  onClose,
  user,
  token,
  onAuthChange,
  onProfileUpdate,
}: AuthProfileModalProps) {
  const [mode, setMode] = useState<ModalMode>('profile');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  // Profile form state
  const [name, setName] = useState(user?.name ?? '');
  const [city, setCity] = useState(user?.city ?? 'Bengaluru');
  const [address, setAddress] = useState(user?.address ?? '');
  const [diet, setDiet] = useState<DietType>(user?.diet ?? 'veg');
  const [allergens, setAllergens] = useState<string[]>(user?.allergens ?? []);
  const [budget, setBudget] = useState(String(user?.budget ?? 500));
  const [langPref, setLangPref] = useState<'en' | 'hinglish'>(user?.language_preference ?? 'en');

  // Auth fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    if (open && user) {
      setMode('profile');
      setName(user.name);
      setCity(user.city);
      setAddress(user.address);
      setDiet(user.diet);
      setAllergens(user.allergens);
      setBudget(String(user.budget));
      setLangPref(user.language_preference ?? 'en');
      setError('');
      setSuccess('');
    }
  }, [open, user]);

  if (!open) return null;

  const toggleAllergen = (a: string) => {
    setAllergens((prev) =>
      prev.includes(a) ? prev.filter((item) => item !== a) : [...prev, a]
    );
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const { user: updated } = await api.updateProfile(token, {
        name,
        city,
        address,
        diet,
        allergens,
        budget: Number(budget) || 500,
        language_preference: langPref,
      });
      onProfileUpdate(updated);
      setSuccess('Profile saved. Guardrails now enforce these preferences immediately.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const session = await api.login(email, password);
      onAuthChange(session);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid credentials.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const session = await api.register({
        name: name || 'New Diner',
        email,
        password,
        city,
        address: address || undefined,
        diet,
        allergens,
        budget: Number(budget) || 500,
      });
      onAuthChange(session);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchPersona = async (persona: 'priya' | 'meera' | 'arjun') => {
    setBusy(true);
    setError('');
    try {
      const session = await api.demoLogin(persona);
      onAuthChange(session);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to switch persona.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-dialog-title"
    >
      <div className="bg-white border border-[#E8E5DF] rounded-xl w-full max-w-lg max-h-[90vh] overflow-y-auto thin-scroll p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#E8E5DF]">
          <div>
            <h2 id="profile-dialog-title" className="font-display text-xl font-semibold text-[#1C1917]">
              {mode === 'profile' ? 'Dining Profile & Safety' : mode === 'login' ? 'Sign In' : 'Create Account'}
            </h2>
            <p className="text-xs text-[#57534E] mt-1">
              Diet, allergens, address, and budget are enforced in server code for both Genie and MCP.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account dialog"
            className="p-1.5 text-[#57534E] hover:text-[#1C1917] rounded-lg hover:bg-[#F3F1ED] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode tabs */}
        <div className="flex items-center gap-1 p-1 bg-[#F3F1ED] rounded-lg mt-4">
          {(['profile', 'login', 'register'] as ModalMode[]).map((m) => (
            <button
              key={m}
              type="button"
              disabled={m === 'profile' && !user}
              onClick={() => {
                setMode(m);
                setError('');
                setSuccess('');
              }}
              className={`flex-1 py-1.5 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                mode === m
                  ? 'bg-white text-[#1C1917] shadow-sm'
                  : 'text-[#57534E] hover:text-[#1C1917] disabled:opacity-40'
              }`}
            >
              {m === 'profile' ? 'Profile' : m === 'login' ? 'Sign In' : 'Sign Up'}
            </button>
          ))}
        </div>

        {/* Quick demo personas */}
        <div className="mt-4 pt-4 border-t border-[#E8E5DF]">
          <p className="text-xs font-medium text-[#57534E] mb-2">Quick switch demo profile</p>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { key: 'priya', name: 'Priya', meta: 'Bengaluru · Veg · Peanut' },
                { key: 'meera', name: 'Meera', meta: 'Delhi · Jain · Gluten' },
                { key: 'arjun', name: 'Arjun', meta: 'Mumbai · Non-Veg · Shellfish' },
              ] as const
            ).map((p) => (
              <button
                key={p.key}
                type="button"
                disabled={busy}
                onClick={() => handleSwitchPersona(p.key)}
                className="text-left p-2.5 rounded-lg border border-[#E8E5DF] hover:border-[#1C1917] transition-colors cursor-pointer"
              >
                <div className="text-xs font-semibold text-[#1C1917]">{p.name}</div>
                <div className="text-[11px] text-[#57534E] mt-0.5 leading-tight">{p.meta}</div>
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div role="alert" className="mt-4 p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
            {error}
          </div>
        )}
        {success && (
          <div role="status" className="mt-4 p-3 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#166534]">
            {success}
          </div>
        )}

        {mode === 'login' && (
          <form onSubmit={handleLogin} className="mt-4 space-y-3">
            <div>
              <label htmlFor="login-email" className="block text-xs font-medium text-[#1C1917] mb-1">Email</label>
              <input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E8E5DF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
              />
            </div>
            <div>
              <label htmlFor="login-password" className="block text-xs font-medium text-[#1C1917] mb-1">Password</label>
              <input
                id="login-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E8E5DF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 text-sm font-medium text-white bg-[#D9480F] hover:bg-[#BF3D0B] rounded-lg cursor-pointer disabled:opacity-60"
            >
              {busy ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        )}

        {(mode === 'profile' || mode === 'register') && (
          <form onSubmit={mode === 'profile' ? handleSaveProfile : handleRegister} className="mt-4 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="prof-name" className="block text-xs font-medium text-[#1C1917] mb-1">Name</label>
                <input
                  id="prof-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E8E5DF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
                />
              </div>
              <div>
                <label htmlFor="prof-city" className="block text-xs font-medium text-[#1C1917] mb-1">City</label>
                <select
                  id="prof-city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E8E5DF] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
                >
                  {CITIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>

            {mode === 'register' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-email" className="block text-xs font-medium text-[#1C1917] mb-1">Email</label>
                  <input
                    id="reg-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E8E5DF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
                  />
                </div>
                <div>
                  <label htmlFor="reg-pass" className="block text-xs font-medium text-[#1C1917] mb-1">Password (min 6 chars)</label>
                  <input
                    id="reg-pass"
                    type="password"
                    minLength={6}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#E8E5DF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="prof-address" className="block text-xs font-medium text-[#1C1917] mb-1">Delivery Address</label>
              <input
                id="prof-address"
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, area, city"
                className="w-full px-3 py-2 text-sm border border-[#E8E5DF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="prof-diet" className="block text-xs font-medium text-[#1C1917] mb-1">Diet Rule</label>
                <select
                  id="prof-diet"
                  value={diet}
                  onChange={(e) => setDiet(e.target.value as DietType)}
                  className="w-full px-3 py-2 text-sm border border-[#E8E5DF] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
                >
                  {(['veg', 'jain', 'eggetarian', 'nonveg'] as DietType[]).map((d) => (
                    <option key={d} value={d}>{formatDietLabel(d)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="prof-budget" className="block text-xs font-medium text-[#1C1917] mb-1">Default Budget (₹)</label>
                <input
                  id="prof-budget"
                  type="number"
                  min={50}
                  max={50000}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#E8E5DF] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
                />
              </div>
            </div>

            <fieldset>
              <legend className="text-xs font-medium text-[#1C1917] mb-2">
                Blocked Allergens (strictly rejected in code)
              </legend>
              <div className="flex flex-wrap gap-1.5">
                {ALL_ALLERGENS.map((a) => {
                  const selected = allergens.includes(a);
                  return (
                    <button
                      key={a}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleAllergen(a)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                        selected
                          ? 'bg-[#FEF2F2] border-[#DC2626] text-[#991B1B]'
                          : 'bg-white border-[#E8E5DF] text-[#57534E] hover:border-[#1C1917]'
                      }`}
                    >
                      {a.replace('_', ' ')}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {mode === 'profile' && (
              <div>
                <label htmlFor="prof-lang" className="block text-xs font-medium text-[#1C1917] mb-1">Genie Language Style</label>
                <select
                  id="prof-lang"
                  value={langPref}
                  onChange={(e) => setLangPref(e.target.value as 'en' | 'hinglish')}
                  className="w-full px-3 py-2 text-sm border border-[#E8E5DF] rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#D9480F]"
                >
                  <option value="en">English (auto-match Hinglish)</option>
                  <option value="hinglish">Hinglish preferred</option>
                </select>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 text-sm font-medium text-white bg-[#D9480F] hover:bg-[#BF3D0B] rounded-lg cursor-pointer disabled:opacity-60"
            >
              {busy
                ? 'Saving...'
                : mode === 'profile'
                  ? 'Save Profile Preferences'
                  : 'Create Account'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
