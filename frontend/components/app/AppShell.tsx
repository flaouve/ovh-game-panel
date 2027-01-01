import { useEffect, useRef, useState, lazy, Suspense } from 'react';
import { Menu } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import { useFocusTrap } from '../../src/ui/utils/useFocusTrap';
import { Sidebar } from '../Sidebar';
import { GameServersTable } from '../GameServersTable';
import { DashboardOverview } from '../DashboardOverview';
import { InstallGameServer } from '../InstallGameServer';
import { UserAdministration } from '../UserAdministration';
import { ServerConsoleTabs } from '../ServerConsoleTabs';
import { apiClient } from '../../utils/api';
import { LogPromptToasts } from '../LogPromptToasts';
import { ConfirmationModal } from '../ConfirmationModal';
import { ChangePasswordModal } from '../ChangePasswordModal';
import { AppPageLayout } from '../../src/ui/layout';

const HostStatus = lazy(() => import('../HostStatus').then((m) => ({ default: m.HostStatus })));
import type { CLIMessage } from '../../types/cli';
import type { GameServer, InstallInteraction, InstallStep, ServerPlayers } from '../../types/gameServer';
import type { AuthUser } from '../../utils/permissions';
import type { InstallGameHandlerPayload } from './appActionHandlers';
import type {
  LogEntry,
  ServerHistoryById,
  ServerLogs,
  ServerMetricHistoryPoint,
} from '../../utils/serverRuntime';
import { nextId } from '../../utils/uid';
import type { ActiveLogPromptToast, ConsoleTerminalTarget } from './appRuntime';
import { AppButton } from '../../src/ui/components';
import { supportsConsoleCommand } from '../../utils/providerCapabilities';

interface AppShellProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (open: boolean) => void;
  handleRequestLogout: () => void;
  handleOpenChangePassword: () => void;
  canManageUsers: boolean;
  currentUser: AuthUser | null;
  pageShellClassName: string;
  gameServers: GameServer[];
  serverMetricsHistoryById: Record<string, ServerMetricHistoryPoint[]>;
  serversPlayersById: Record<string, ServerPlayers>;
  onLoadServerMetricsHistory: (serverId: string) => void;
  serverHistoryById: ServerHistoryById;
  gameNamesByKey: Record<string, string>;
  serverPermissionsById: Record<string, string[]>;
  handleDeleteServer: (id: string) => Promise<void>;
  handleServerAction: (serverId: string, serverName: string, action: string) => Promise<void>;
  openConsoleTerminal: (serverId: number, serverName: string) => void;
  handleRenameServer: (id: string, newName: string) => Promise<void>;
  handleRefreshServerSnapshot: () => Promise<void>;
  handleStartAll: () => void;
  handleStopAll: () => void;
  canInstallServers: boolean;
  installModalOpen: boolean;
  setInstallModalOpen: (open: boolean) => void;
  handleInstallGame: (payload: InstallGameHandlerPayload) => Promise<void>;
  installing: boolean;
  installError: string | null;
  installProgressPercent: number | null;
  installStatus: string | null;
  installServerId: number | null;
  installInteraction: InstallInteraction | null;
  setInstallInteraction: (v: InstallInteraction | null) => void;
  installPlan: InstallStep[];
  installPermissionsSyncing: boolean;
  usedInstallPorts: { tcp: Set<number>; udp: Set<number> };
  handleClearInstallError: () => void;
  openInstallLogs: (serverId: number) => void;
  serverLogs: ServerLogs;
  onAppendServerLog: (serverId: string, log: LogEntry) => void;
  cliMessages: CLIMessage[];
  handleClearServerLogs: (serverId: string) => void;
  handleClearCLI: () => void;
  activeConsoleTab: string | null;
  setActiveConsoleTab: (tab: string | null) => void;
  handleCloseConsoleTab: (serverId: string) => void;
  openConsoleTabs: string[];
  consoleOpenRequestId: number;
  consoleTerminalTarget: ConsoleTerminalTarget | null;
  setConsoleTerminalTarget: (target: ConsoleTerminalTarget | null) => void;
  activeLogPromptToasts: ActiveLogPromptToast[];
  removeLogPromptToast: (toastId: string) => void;
  logoutConfirmOpen: boolean;
  setLogoutConfirmOpen: (open: boolean) => void;
  handleLogout: () => void;
  changePasswordOpen: boolean;
  setChangePasswordOpen: (open: boolean) => void;
  currentUserId: number | null;
}

export function AppShell({
  activeTab,
  setActiveTab,
  mobileMenuOpen,
  setMobileMenuOpen,
  handleRequestLogout,
  handleOpenChangePassword,
  canManageUsers,
  currentUser,
  pageShellClassName,
  gameServers,
  serverMetricsHistoryById,
  serversPlayersById,
  onLoadServerMetricsHistory,
  serverHistoryById,
  gameNamesByKey,
  serverPermissionsById,
  handleDeleteServer,
  handleServerAction,
  handleRenameServer,
  handleRefreshServerSnapshot,
  handleStartAll,
  handleStopAll,
  canInstallServers,
  installModalOpen,
  setInstallModalOpen,
  handleInstallGame,
  installing,
  installError,
  installProgressPercent,
  installStatus,
  installServerId,
  installInteraction,
  setInstallInteraction,
  installPlan,
  installPermissionsSyncing,
  usedInstallPorts,
  handleClearInstallError,
  openInstallLogs,
  serverLogs,
  onAppendServerLog,
  cliMessages,
  handleClearServerLogs,
  handleClearCLI,
  activeConsoleTab,
  setActiveConsoleTab,
  handleCloseConsoleTab,
  openConsoleTabs,
  consoleOpenRequestId,
  activeLogPromptToasts,
  removeLogPromptToast,
  logoutConfirmOpen,
  setLogoutConfirmOpen,
  handleLogout,
  changePasswordOpen,
  setChangePasswordOpen,
  currentUserId,
}: AppShellProps) {
  const mobileNavRef = useRef<HTMLDivElement>(null);
  useFocusTrap(mobileMenuOpen, mobileNavRef, { onEscape: () => setMobileMenuOpen(false) });

  const { consoleLayout } = useTheme();
  const [consoleModalOpen, setConsoleModalOpen] = useState(false);

  useEffect(() => {
    if (consoleOpenRequestId > 0 && consoleLayout === 'modal') {
      setConsoleModalOpen(true);
    }
  }, [consoleOpenRequestId, consoleLayout]);

  useEffect(() => {
    if (consoleLayout === 'panel') {
      setConsoleModalOpen(false);
    }
  }, [consoleLayout]);

  const canSendCommandByServer: Record<string, boolean> = {};
  for (const server of gameServers) {
    const perms = serverPermissionsById[server.id] ?? [];
    const permitted =
      Boolean(currentUser?.isRoot) || perms.includes('*') || perms.includes('server.command.send');
    canSendCommandByServer[server.id] = permitted && supportsConsoleCommand(server.providerMetadataJson);
  }

  const handleSendConsoleCommand = async (serverId: string, command: string) => {
    const result = await apiClient.sendConsoleCommand(Number(serverId), command);

    // Some consoles (e.g. Palworld's REST API) return read-command output only in
    // the HTTP response, never in the logs stream. Surface stdout/stderr in the
    // console so it isn't lost. Pretty-print JSON payloads when possible.
    const prettify = (raw: string) => {
      try { return JSON.stringify(JSON.parse(raw), null, 2); } catch { return raw; }
    };
    const appendOutput = (message: string, type: LogEntry['type']) => {
      onAppendServerLog(serverId, {
        id: nextId(),
        timestamp: new Date().toISOString(),
        type,
        message,
      });
    };

    const stdout = (result?.stdout ?? '').trim();
    const stderr = (result?.stderr ?? '').trim();
    if (stdout) appendOutput(prettify(stdout), result?.ok ? 'info' : 'warning');
    if (stderr) appendOutput(stderr, 'error');
  };

  return (
    <div className="pal-island-shell relative flex min-h-screen overflow-x-hidden bg-transparent">
      {/* Subtle drifting atmospheric sky orbs behind all floating islands */}
      <div
        aria-hidden="true"
        className="pal-ambient-orb pointer-events-none fixed -left-24 top-12 -z-10 h-80 w-80 rounded-full bg-[var(--pal-accent)]/12 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pal-ambient-orb pointer-events-none fixed -right-20 bottom-10 -z-10 h-96 w-96 rounded-full bg-[var(--pal-carrot)]/8 blur-3xl"
        style={{ animationDelay: '-4.5s' }}
      />

      <div className="hidden md:block">
        <Sidebar
          activeTab={activeTab}
          onTabChange={setActiveTab}
          onLogout={handleRequestLogout}
          onChangePassword={handleOpenChangePassword}
          canManageUsers={canManageUsers}
          currentUser={currentUser}
        />
      </div>

      <div className={`pal-island md:hidden fixed top-3 left-3 right-3 z-40 rounded-2xl ${mobileMenuOpen ? 'hidden' : ''}`}>
        <div className="flex items-center justify-between px-4 py-3">
          <AppButton
            onClick={() => setMobileMenuOpen(true)}
            tone="ghost"
            aria-label="Open navigation menu"
            aria-haspopup="dialog"
            aria-expanded={mobileMenuOpen}
            aria-controls="gp-mobile-nav"
            className="h-10 w-10 rounded-xl border-none bg-transparent p-2 hover:bg-[var(--pal-sidebar-hover)]"
          >
            <Menu className="w-6 h-6 text-[var(--pal-text)]" />
          </AppButton>
          <div className="flex items-center gap-2 max-w-[70%] select-none">
            <img
              src="/pal-mascot.png"
              alt="Pal Game Panel"
              draggable={false}
              className="h-8 w-auto object-contain select-none"
            />
            <span className="truncate text-base font-bold tracking-tight text-[var(--pal-text)]">
              Pal Game Panel
            </span>
          </div>
          <div className="w-10"></div>
        </div>
      </div>

      {mobileMenuOpen && (
        <>
          <button
            type="button"
            aria-label="Close navigation menu"
            className="fixed inset-0 bg-black/50 z-50 md:hidden"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div
            id="gp-mobile-nav"
            ref={mobileNavRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            tabIndex={-1}
            className="fixed top-0 left-0 bottom-0 w-[280px] z-50 md:hidden overflow-y-auto focus:outline-none bg-[var(--pal-sidebar-bg)]"
          >
            <Sidebar
              activeTab={activeTab}
              onTabChange={(tab) => {
                setActiveTab(tab);
                setMobileMenuOpen(false);
              }}
              onLogout={handleRequestLogout}
              onChangePassword={handleOpenChangePassword}
              canManageUsers={canManageUsers}
              staticLayout
              currentUser={currentUser}
            />
          </div>
        </>
      )}

      <main className="flex-1 w-full overflow-x-hidden bg-transparent pt-20 md:pl-60 md:pt-2">
        {activeTab === 'host-status' && (
          <AppPageLayout className={`${pageShellClassName} pal-view-enter`}>
            <Suspense fallback={<div className="p-6 text-sm text-gray-400">Loading…</div>}>
              <HostStatus />
            </Suspense>
          </AppPageLayout>
        )}

        {activeTab === 'game-servers' && (
          <AppPageLayout className={pageShellClassName}>
            <div className="mb-6">
              <DashboardOverview
                username={currentUser?.username}
                servers={gameServers}
                playersByServer={serversPlayersById}
                canInstall={canInstallServers}
                onOpenInstallModal={() => setInstallModalOpen(true)}
              />
            </div>

            <GameServersTable
              servers={gameServers}
              metricsHistoryByServer={serverMetricsHistoryById}
              playersByServer={serversPlayersById}
              onLoadMetricsHistory={onLoadServerMetricsHistory}
              historyByServer={serverHistoryById}
              gameNamesByKey={gameNamesByKey}
              currentUser={currentUser}
              permissionsByServer={serverPermissionsById}
              onDelete={handleDeleteServer}
              onAction={handleServerAction}
              onRename={handleRenameServer}
              onRefresh={handleRefreshServerSnapshot}
              onStartAll={handleStartAll}
              onStopAll={handleStopAll}
              canInstall={canInstallServers}
              onOpenInstallModal={() => setInstallModalOpen(true)}
            />

            <InstallGameServer
              isOpen={installModalOpen}
              onClose={() => setInstallModalOpen(false)}
              onReopen={() => setInstallModalOpen(true)}
              onInstall={handleInstallGame}
              canInstall={canInstallServers}
              installing={installing}
              installError={installError}
              installProgressPercent={installProgressPercent}
              installStatus={installStatus}
              installServerId={installServerId}
              installInteraction={installInteraction}
              setInstallInteraction={setInstallInteraction}
              installPlan={installPlan}
              installPermissionsSyncing={installPermissionsSyncing}
              canOpenInstallLog={installServerId !== null}
              usedPorts={{
                tcp: Array.from(usedInstallPorts.tcp).sort((a, b) => a - b),
                udp: Array.from(usedInstallPorts.udp).sort((a, b) => a - b),
              }}
              usedServerNames={gameServers.map((server) => server.name)}
              onClearError={handleClearInstallError}
              onOpenConsole={openInstallLogs}
            />

            <div
              id="server-console-logs"
              className={consoleLayout === 'panel' ? 'mt-6 mb-6 sm:mb-8 lg:mb-10' : ''}
            >
              <ServerConsoleTabs
                servers={gameServers}
                logs={serverLogs}
                cliMessages={cliMessages}
                onClearLogs={handleClearServerLogs}
                onClearCLI={handleClearCLI}
                activeTab={activeConsoleTab}
                onSetActiveTab={setActiveConsoleTab}
                onCloseTab={handleCloseConsoleTab}
                openTabs={openConsoleTabs}
                canSendCommandByServer={canSendCommandByServer}
                onSendCommand={handleSendConsoleCommand}
                consoleLayout={consoleLayout}
                isModalOpen={consoleModalOpen}
                onCloseModal={() => setConsoleModalOpen(false)}
              />
            </div>
          </AppPageLayout>
        )}

        {activeTab === 'admin-users' && (
          <AppPageLayout className={`${pageShellClassName} pal-view-enter`}>
            <UserAdministration
              servers={gameServers}
              currentUserId={currentUserId}
              canManageUsers={canManageUsers}
            />
          </AppPageLayout>
        )}
      </main>

      <LogPromptToasts toasts={activeLogPromptToasts} onClose={removeLogPromptToast} />

      <ConfirmationModal
        isOpen={logoutConfirmOpen}
        onClose={() => setLogoutConfirmOpen(false)}
        onConfirm={handleLogout}
        title="Log out?"
        message="Are you sure you want to log out of the panel?"
        confirmText="Log out"
        confirmButtonClass="bg-red-600 hover:bg-red-700"
        showCloseButton={false}
        icon="danger"
      />

      <ChangePasswordModal
        isOpen={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
      />
    </div>
  );
}

