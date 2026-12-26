import type { UserProfile } from '../shared/types';

export type AppTab = 'genie' | 'restaurants' | 'orders' | 'mcp';

interface HeaderProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  user: UserProfile | null;
  cartCount: number;
  activeOrderCount: number;
  onOpenAccount: () => void;
}

export function Header({
  activeTab,
  onTabChange,
  user,
  cartCount,
  activeOrderCount,
  onOpenAccount,
}: HeaderProps) {
  const navItems: Array<{ id: AppTab; label: string; count?: number }> = [
    { id: 'genie', label: 'Genie' },
    { id: 'restaurants', label: 'Restaurants' },
    { id: 'orders', label: 'Orders', count: activeOrderCount > 0 ? activeOrderCount : undefined },
    { id: 'mcp', label: 'MCP & Evals' },
  ];

  return (
    <header className="sticky top-0 z-30 bg-[#FAF9F7]/95 backdrop-blur-sm border-b border-[#E8E5DF]">
      <div className="max-w-[1380px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Single text wordmark */}
        <button
          type="button"
          onClick={() => onTabChange('genie')}
          className="font-display text-xl font-bold tracking-tight text-[#1C1917] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9480F] rounded"
        >
          Twiggy
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav aria-label="Primary navigation" className="flex items-center gap-4 sm:gap-7 overflow-x-auto thin-scroll">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                className={`relative py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9480F] rounded ${
                  active ? 'text-[#1C1917]' : 'text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                {item.label}
                {item.count !== undefined && (
                  <span className="ml-1.5 font-mono text-xs tabular-nums text-[#D9480F]">
                    {item.count}
                  </span>
                )}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#D9480F]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary account action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onOpenAccount}
            className="px-4 py-2 text-sm font-medium text-white bg-[#1C1917] hover:bg-[#332E2A] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9480F]"
          >
            {user ? `${user.name.split(' ')[0]}${cartCount > 0 ? ` (${cartCount})` : ''}` : 'Sign in'}
          </button>
        </div>
      </div>
    </header>
  );
}
