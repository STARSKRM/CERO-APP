import React, { useEffect, useState } from 'react';
import { Check, GripVertical, LogIn, LogOut, Sparkles, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  CARBON_PLANS,
  type CompanionProfile,
  type PlanTier,
  type UserAccountProfile,
} from '../types/cero';
import {
  DetentButton,
  DirectionalSlideView,
  FeedbackInput,
  FlipExpandingCard,
  HoldToConfirmButton,
  MagneticButton,
  PointerReorderList,
  SelectionDeckStack,
  SkeletonCrossfade,
  SlidingGlassTabs,
  SpotlightCard,
  SpringCounter,
  useKeepMountedPresence,
} from './ui/MotionPrimitives';

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
  authUser: User | null;
  account: UserAccountProfile;
  companion: CompanionProfile;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSaveAccount: (patch: { displayName: string; birthday: string; planTier: PlanTier }) => Promise<void>;
  onClearLearned?: (nextFacts: string[]) => void;
}

function formatDuration(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m`;
}

export const AccountModal: React.FC<AccountModalProps> = ({
  open,
  onClose,
  authUser,
  account,
  companion,
  onSignIn,
  onSignOut,
  onSaveAccount,
  onClearLearned,
}) => {
  const { mounted, visible } = useKeepMountedPresence(open, 220);
  const [tab, setTab] = useState<'profile' | 'bond'>('profile');
  const [displayName, setDisplayName] = useState(account.displayName);
  const [birthday, setBirthday] = useState(account.birthday);
  const [planTier, setPlanTier] = useState<PlanTier>(account.planTier);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [selectedFacts, setSelectedFacts] = useState<Set<string>>(new Set());
  const [orderedFacts, setOrderedFacts] = useState<{ id: string; text: string }[]>([]);

  useEffect(() => {
    if (open) {
      setDisplayName(account.displayName);
      setBirthday(account.birthday);
      setPlanTier(account.planTier);
      setError(null);
      setSelectedFacts(new Set());
      setOrderedFacts(
        (companion.learnedFacts || []).slice(-6).map((text, idx) => ({
          id: `${idx}_${text.slice(0, 12)}`,
          text,
        }))
      );
    }
  }, [open, account.displayName, account.birthday, account.planTier, companion.learnedFacts]);

  if (!mounted) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setError('please enter a name.');
      setShakeKey((k) => k + 1);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSaveAccount({
        displayName: displayName.trim(),
        birthday,
        planTier,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'unable to save profile.');
      setShakeKey((k) => k + 1);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
      style={{
        backgroundColor: 'var(--scrim-backdrop)',
        opacity: visible ? 1 : 0,
        transition: 'opacity var(--dur-base) var(--ease-spatial)',
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Account and Profile"
    >
      <div
        className="cero-surface-modal w-full max-w-md squircle-outer overflow-hidden"
        style={{
          transform: visible ? 'scale(1) translate3d(0, 0, 0)' : 'scale(0.96) translate3d(0, 8px, 0)',
          transition: 'transform var(--dur-base) var(--ease-spatial)',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-5 pb-3">
          <h2 className="heading-display text-lg">account &amp; profile</h2>
          <DetentButton
            type="button"
            onClick={onClose}
            aria-label="Close account settings"
            className="p-1.5 squircle-inner"
            style={{ color: 'var(--fg-secondary)' }}
          >
            <X className="w-4 h-4" />
          </DetentButton>
        </div>

        {/* Sliding SnellGlass Tabs */}
        <div className="px-6 pb-3">
          <SlidingGlassTabs
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'profile', label: 'profile & plan' },
              { id: 'bond', label: 'cero bond' },
            ]}
          />
        </div>

        <form onSubmit={handleSave} className="px-6 pb-6 pt-2 max-h-[75vh] overflow-y-auto">
          <DirectionalSlideView index={tab === 'profile' ? 0 : 1}>
            {tab === 'profile' ? (
              <div className="space-y-6">
                {/* Cloud Sync */}
                <div
                  className="flex items-center justify-between gap-3 squircle-mid px-4 py-3"
                  style={{
                    backgroundColor: 'var(--bg-well)',
                    border: '1px solid var(--border-seam)',
                  }}
                >
                  <div className="min-w-0">
                    <p className="micro-meta" style={{ color: 'var(--fg-muted)' }}>
                      {authUser ? 'cloud account' : 'local session'}
                    </p>
                    <p className="text-sm font-medium truncate mt-1">
                      {authUser ? authUser.email || authUser.displayName : 'sign in to sync across devices'}
                    </p>
                  </div>
                  {authUser ? (
                    <DetentButton
                      type="button"
                      onClick={() => onSignOut()}
                      className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 squircle-inner text-xs font-medium"
                      style={{
                        border: '1px solid var(--border-seam)',
                        color: 'var(--fg-primary)',
                      }}
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      sign out
                    </DetentButton>
                  ) : (
                    <MagneticButton
                      type="button"
                      onClick={() => onSignIn()}
                      className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 squircle-inner text-xs font-medium"
                      style={{
                        backgroundColor: 'var(--fg-primary)',
                        color: 'var(--bg-canvas)',
                      }}
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      sign in
                    </MagneticButton>
                  )}
                </div>

                {/* Display Name */}
                <div>
                  <label
                    htmlFor="profile-name"
                    className="block micro-meta mb-1.5"
                    style={{ color: 'var(--fg-secondary)' }}
                  >
                    your name
                  </label>
                  <FeedbackInput
                    id="profile-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => {
                      setDisplayName(e.target.value);
                      if (error) setError(null);
                    }}
                    maxLength={80}
                    placeholder="Creator"
                    invalid={Boolean(error && !displayName.trim())}
                    valid={displayName.trim().length > 0 && !error}
                    shakeKey={shakeKey}
                  />
                </div>

                {/* Birthday */}
                <div>
                  <label
                    htmlFor="profile-birthday"
                    className="block micro-meta mb-1.5"
                    style={{ color: 'var(--fg-secondary)' }}
                  >
                    birthday
                  </label>
                  <FeedbackInput
                    id="profile-birthday"
                    type="date"
                    value={birthday}
                    onChange={(e) => setBirthday(e.target.value)}
                    valid={Boolean(birthday)}
                  />
                  <SkeletonCrossfade loading={saving && Boolean(birthday)} skeletonHeight={22}>
                    <p className="mt-1.5 text-xs" style={{ color: 'var(--fg-secondary)' }}>
                      cero shapes himself quietly around you{companion.sunSign ? ` · ${companion.sunSign.toLowerCase()}` : ''}.
                    </p>
                  </SkeletonCrossfade>
                </div>

                {/* Monthly Carbon Plan */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="micro-meta" style={{ color: 'var(--fg-secondary)' }}>
                      monthly carbon allowance
                    </span>
                    <SpringCounter
                      value={companion.carbonBalance}
                      suffix=" left"
                      className="micro-meta"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {(Object.keys(CARBON_PLANS) as PlanTier[]).map((tier) => {
                      const plan = CARBON_PLANS[tier];
                      const selected = planTier === tier;
                      return (
                        <SpotlightCard
                          key={tier}
                          onClick={() => setPlanTier(tier)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setPlanTier(tier);
                            }
                          }}
                          className="flex items-center justify-between squircle-mid px-4 py-3 text-left cursor-pointer transition-colors"
                          style={{
                            backgroundColor: selected ? 'var(--bg-well)' : 'var(--bg-surface)',
                            borderColor: selected ? 'var(--accent-primary)' : 'var(--border-seam)',
                            boxShadow: selected ? 'var(--glow-focus)' : 'none',
                          }}
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium lowercase">{plan.label}</span>
                              <span className="text-xs" style={{ color: 'var(--fg-muted)' }}>
                                {plan.priceLabel}
                              </span>
                            </div>
                            <span className="micro-meta mt-0.5 block" style={{ color: 'var(--fg-secondary)' }}>
                              {plan.monthlyCarbon.toLocaleString()} carbon / mo
                            </span>
                          </div>
                          {selected && <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--accent-primary)' }} />}
                        </SpotlightCard>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="grid grid-cols-2 gap-3">
                  <div
                    className="squircle-mid px-4 py-3"
                    style={{ backgroundColor: 'var(--bg-well)', border: '1px solid var(--border-seam)' }}
                  >
                    <p className="micro-meta" style={{ color: 'var(--fg-muted)' }}>time together</p>
                    <p className="text-base font-semibold mt-1 tabular-nums">
                      {formatDuration(companion.timeLoggedSeconds)}
                    </p>
                  </div>
                  <div
                    className="squircle-mid px-4 py-3"
                    style={{ backgroundColor: 'var(--bg-well)', border: '1px solid var(--border-seam)' }}
                  >
                    <p className="micro-meta" style={{ color: 'var(--fg-muted)' }}>carbon absorbed</p>
                    <SpringCounter
                      value={companion.carbonAbsorbed}
                      className="text-base font-semibold mt-1 block"
                    />
                  </div>
                </div>

                <FlipExpandingCard
                  title="personality & form"
                  summary={`${companion.periodicElement || 'C'} · tier ${companion.formTier} · ${companion.emotionalState}`}
                >
                  <div className="space-y-1.5 text-xs" style={{ color: 'var(--fg-secondary)' }}>
                    <p>seed: {companion.seed}</p>
                    <p>voice: {companion.voiceName}</p>
                    {companion.selfUpgrades.length > 0 && (
                      <p className="flex items-center gap-1.5 pt-1">
                        <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent-gold)' }} />
                        {companion.selfUpgrades.slice(-3).join(' · ')}
                      </p>
                    )}
                  </div>
                </FlipExpandingCard>

                {orderedFacts.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="micro-meta" style={{ color: 'var(--fg-secondary)' }}>
                        what cero learned from you
                      </span>
                      {onClearLearned && (
                        <HoldToConfirmButton
                          label="forget all"
                          confirmLabel="hold 1s"
                          onConfirm={() => {
                            setOrderedFacts([]);
                            onClearLearned([]);
                          }}
                        />
                      )}
                    </div>

                    <SelectionDeckStack selectedCount={selectedFacts.size}>
                      <PointerReorderList
                        items={orderedFacts}
                        onReorder={(next) => {
                          setOrderedFacts(next);
                          onClearLearned?.(next.map((x) => x.text));
                        }}
                        renderItem={(item) => {
                          const checked = selectedFacts.has(item.id);
                          return (
                            <div
                              onClick={() => {
                                setSelectedFacts((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(item.id)) next.delete(item.id);
                                  else next.add(item.id);
                                  return next;
                                });
                              }}
                              className="flex items-center justify-between gap-2 squircle-inner px-3 py-2 text-xs cursor-pointer"
                              style={{
                                backgroundColor: checked ? 'var(--bg-surface)' : 'var(--bg-well)',
                                border: `1px solid ${checked ? 'var(--accent-primary)' : 'var(--border-seam)'}`,
                              }}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <GripVertical className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--fg-muted)' }} />
                                <span className="truncate">{item.text}</span>
                              </span>
                              {checked && <Check className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-primary)' }} />}
                            </div>
                          );
                        }}
                      />
                    </SelectionDeckStack>
                  </div>
                )}
              </div>
            )}
          </DirectionalSlideView>

          {error && (
            <p className="mt-4 text-xs" style={{ color: 'var(--accent-crimson)' }}>
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-6">
            <DetentButton
              type="button"
              onClick={onClose}
              className="px-4 py-2 squircle-inner text-sm font-medium lowercase"
              style={{ color: 'var(--fg-secondary)' }}
            >
              cancel
            </DetentButton>
            <MagneticButton
              type="submit"
              disabled={saving}
              className="px-5 py-2 squircle-inner text-sm font-medium lowercase disabled:opacity-50"
              style={{
                backgroundColor: 'var(--fg-primary)',
                color: 'var(--bg-canvas)',
              }}
            >
              {saving ? 'saving...' : 'save profile'}
            </MagneticButton>
          </div>
        </form>
      </div>
    </div>
  );
};
