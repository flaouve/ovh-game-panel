import type { SettingsTab } from './access';

export const SERVER_SETTINGS_THEME = {
  modalBg: 'bg-[var(--pal-card)]',
  sidebarBg: 'bg-[var(--pal-elevated)]',
  contentBg: 'bg-[var(--pal-card)]',
  borderColor: 'border-[var(--pal-border)]',
  textPrimary: 'text-[var(--pal-text)]',
  textSecondary: 'text-[var(--pal-text-muted)]',
  hoverBg: 'hover:bg-[var(--pal-elevated)]',
  activeBg: 'bg-[var(--pal-primary)]',
  inputBg: 'bg-[var(--pal-input)]',
  inputBorder: 'border-[var(--pal-border-strong)]',
} as const;

export function createSettingsTabButtonClass(
  activeTab: SettingsTab,
  canAccessTab: (tab: SettingsTab) => boolean,
  activeBg: string,
  textPrimary: string,
  hoverBg: string
) {
  return (tab: SettingsTab) =>
    `transition-colors ${
      !canAccessTab(tab)
        ? 'text-gray-500 bg-transparent cursor-not-allowed opacity-60'
        : activeTab === tab
          ? `${activeBg} text-[var(--pal-primary-foreground)]`
          : `${textPrimary} bg-transparent ${hoverBg}`
    }`;
}
