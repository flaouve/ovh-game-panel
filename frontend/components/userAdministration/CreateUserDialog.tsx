import { useState } from 'react';
import { AlertCircle, Eye, EyeOff, Plus } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { MAX_USERS } from './utils';
import { AppButton, AppInput } from '../../src/ui/components';

interface CreateUserDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  createLoading: boolean;
  userLimitReached: boolean;
  createUsername: string;
  setCreateUsername: (value: string) => void;
  createPassword: string;
  setCreatePassword: (value: string) => void;
  createPasswordConfirm: string;
  setCreatePasswordConfirm: (value: string) => void;
  onCreateUser: () => void;
  error?: string | null;
}

export function CreateUserDialog({
  open,
  onOpenChange,
  createLoading,
  userLimitReached,
  createUsername,
  setCreateUsername,
  createPassword,
  setCreatePassword,
  createPasswordConfirm,
  setCreatePasswordConfirm,
  onCreateUser,
  error,
}: CreateUserDialogProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [showPasswordConfirm, setShowPasswordConfirm] = useState(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="pal-island pal-modal-pop w-[94vw] sm:w-full max-h-[90vh] sm:max-w-[440px] overflow-hidden rounded-3xl p-0 text-[var(--pal-text)]">
        <div className="max-h-[90vh] overflow-y-auto hide-scrollbar p-6 md:p-7">
          <DialogHeader className="border-b border-[var(--pal-border)] pb-5 pr-8">
            <DialogTitle className="text-xl font-bold text-[var(--pal-text)]">Create user</DialogTitle>
            <DialogDescription className="leading-relaxed text-[var(--pal-text-muted)]">
              Create the account directly from the panel. The user is enabled immediately.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 pt-6">
            {userLimitReached && (
              <div className="rounded-xl border border-[var(--pal-carrot)]/40 bg-[var(--pal-carrot-soft)] px-3.5 py-2.5 text-xs text-[var(--pal-carrot)]">
                Limit reached: maximum {MAX_USERS} users.
              </div>
            )}

            <div className="space-y-3">
              <AppInput
                value={createUsername}
                onChange={(event) => setCreateUsername(event.target.value)}
                placeholder="Username"
                name="new-user-username"
                autoComplete="off"
                className="prevent-autofill w-full rounded-xl border border-[var(--pal-border)] bg-[var(--pal-input)] px-3.5 py-2.5 text-sm text-[var(--pal-text)] focus:border-[var(--pal-primary)] focus:outline-none"
              />
              <div className="relative">
                <AppInput
                  value={createPassword}
                  onChange={(event) => setCreatePassword(event.target.value)}
                  placeholder="Password"
                  name="new-user-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  className="prevent-autofill w-full rounded-xl border border-[var(--pal-border)] bg-[var(--pal-input)] px-3.5 py-2.5 pr-10 text-sm text-[var(--pal-text)] focus:border-[var(--pal-primary)] focus:outline-none"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--pal-text-muted)] transition-colors hover:text-[var(--pal-text)]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <div className="relative">
                <AppInput
                  value={createPasswordConfirm}
                  onChange={(event) => setCreatePasswordConfirm(event.target.value)}
                  placeholder="Confirm password"
                  name="new-user-password-confirm"
                  type={showPasswordConfirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  className="prevent-autofill w-full rounded-xl border border-[var(--pal-border)] bg-[var(--pal-input)] px-3.5 py-2.5 pr-10 text-sm text-[var(--pal-text)] focus:border-[var(--pal-primary)] focus:outline-none"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPasswordConfirm((s) => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--pal-text-muted)] transition-colors hover:text-[var(--pal-text)]"
                >
                  {showPasswordConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-red-400/40 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300">
                <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-col-reverse gap-2.5 border-t border-[var(--pal-border)] pt-4 sm:flex-row">
              <AppButton
                type="button"
                tone="neutral"
                onClick={() => onOpenChange(false)}
                disabled={createLoading}
                className="flex-1 rounded-xl px-4 py-2.5 text-sm disabled:opacity-60"
              >
                Cancel
              </AppButton>
              <AppButton
                type="button"
                tone="primary"
                onClick={onCreateUser}
                disabled={createLoading || userLimitReached}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
              >
                <Plus className="h-4 w-4" />
                {createLoading ? 'Creating...' : 'Create user'}
              </AppButton>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
