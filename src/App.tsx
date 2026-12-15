import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Headphones,
  MessageCircle,
  Mic,
  MicOff,
  Phone,
  Settings,
  Trash2,
  User as UserIcon,
  Volume2,
  X,
} from 'lucide-react';
import { CeroStageCanvas } from './components/CeroStageCanvas';
import { AccountModal } from './components/AccountModal';
import { CameraModal } from './components/CameraModal';
import { SnellGlass, SnellGlassProvider } from './components/ui/SnellGlass';
import {
  AsymptoticProgressBar,
  CollapsibleGridRow,
  DetentButton,
  ElasticScrollArea,
  EmptyStateTransition,
  ExpandingIconPill,
  FloatingSelectionToolbar,
  HoldToConfirmButton,
  MagneticButton,
  MorphIcon,
  SparkBurstCanvas,
  SpringCounter,
  SwipeActionRow,
  ThemeRippleSwitcher,
  UndoToast,
  useKeepMountedPresence,
  type ThemeMode,
} from './components/ui/MotionPrimitives';
import { resolveCeroVoiceAppearance } from './data/ceroEvolutionCodex';
import {
  CARBON_PLANS,
  createStarterCompanion,
  type ArmorStyle,
  type CeroActivityState,
  type CeroEmotion,
  type ChatTurn,
  type CompanionProfile,
  type PlanTier,
  type SoundMode,
  type UserAccountProfile,
} from './types/cero';
import {
  addCloudMessage,
  createCloudCompanion,
  loadCloudCompanionBundle,
  loadOrCreateUserAccount,
  signInWithGoogle,
  signOutUser,
  subscribeAuth,
  updateCloudCompanion,
  updateUserAccount,
} from './lib/firebase';

const LS_COMPANION_KEY = 'cero_minimal_companion_v1';
const LS_ACCOUNT_KEY = 'cero_minimal_account_v1';
const LS_MESSAGES_KEY = 'cero_minimal_messages_v1';
const LS_SOUND_MODE_KEY = 'cero_sound_mode_v1';

const VALID_ARMOR: ArmorStyle[] = ['swarm', 'diamond', 'isos', 'c6', 'sovereign'];
const VALID_VOICES: CompanionProfile['voiceName'][] = ['Puck', 'Kore', 'Fenrir', 'Zephyr', 'Charon'];
const VALID_EMOTIONS: CeroEmotion[] = [
  'shy',
  'curious',
  'happy',
  'scared',
  'jumpy',
  'uninterested',
  'thoughtful',
  'excited',
];

function safeLoadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function appendUnique(list: string[], item: string | undefined, max: number): string[] {
  const clean = item?.trim();
  if (!clean) return list;
  const exists = list.some((x) => x.toLowerCase() === clean.toLowerCase());
  if (exists) return list;
  return [...list, clean].slice(-max);
}

function normalizeCarbonScale(c: CompanionProfile): CompanionProfile {
  if (c.carbonMonthlyLimit >= 1_000_000) {
    return {
      ...c,
      carbonBalance: Math.round(c.carbonBalance / 1000),
      carbonMonthlyLimit: Math.round(c.carbonMonthlyLimit / 1000),
      carbonAbsorbed: Math.round(c.carbonAbsorbed / 1000),
    };
  }
  return c;
}

function tierFromArmor(style: ArmorStyle, current: number): number {
  switch (style) {
    case 'diamond':
      return Math.max(current, 2);
    case 'isos':
      return Math.max(current, 3);
    case 'c6':
      return Math.max(current, 4);
    case 'sovereign':
      return 5;
    default:
      return Math.max(1, current);
  }
}

interface AudioOutputOption {
  deviceId: string;
  label: string;
}

function CeroWorkspace() {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [account, setAccount] = useState<UserAccountProfile>(() =>
    safeLoadJson<UserAccountProfile>(LS_ACCOUNT_KEY, {
      uid: 'local',
      displayName: 'Creator',
      birthday: '',
      planTier: 'spark',
      themePreference: 'light',
    })
  );
  const [companion, setCompanion] = useState<CompanionProfile>(() =>
    normalizeCarbonScale(safeLoadJson<CompanionProfile>(LS_COMPANION_KEY, createStarterCompanion('local')))
  );
  const [messages, setMessages] = useState<ChatTurn[]>(() =>
    safeLoadJson<ChatTurn[]>(LS_MESSAGES_KEY, [
      {
        id: 'welcome_1',
        role: 'cero',
        text: '...? hi... what am i? who are you?',
        emotion: 'shy',
        createdAt: new Date().toISOString(),
      },
    ])
  );

  const [soundMode, setSoundMode] = useState<SoundMode>(() =>
    safeLoadJson<SoundMode>(LS_SOUND_MODE_KEY, 'speaker')
  );
  const [audioOutputs, setAudioOutputs] = useState<AudioOutputOption[]>([]);
  const [selectedSinkId, setSelectedSinkId] = useState<string>('default');

  const [input, setInput] = useState('');
  const [isTypingAir, setIsTypingAir] = useState(false);
  const [readingAirText, setReadingAirText] = useState<string | null>(null);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [eyeActive, setEyeActive] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);

  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [collapsingIds, setCollapsingIds] = useState<Set<string>>(new Set());
  const [undoState, setUndoState] = useState<{
    message: string;
    snapshot: ChatTurn[];
  } | null>(null);
  const [sparkKey, setSparkKey] = useState(0);

  const [activity, setActivity] = useState<CeroActivityState>('idle');
  const [isRecording, setIsRecording] = useState(false);
  const [micStream, setMicStream] = useState<MediaStream | null>(null);
  const [voiceAudioEl, setVoiceAudioEl] = useState<HTMLAudioElement | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [canvasSize, setCanvasSize] = useState(() =>
    typeof window !== 'undefined' ? Math.min(400, Math.max(250, window.innerWidth - 36)) : 380
  );

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCallbackRef = useCallback((el: HTMLAudioElement | null) => {
    audioElRef.current = el;
    setVoiceAudioEl(el);
  }, []);
  const settingsRef = useRef<HTMLDivElement | null>(null);
  const hiddenInputRef = useRef<HTMLInputElement | null>(null);
  const wordStreamRef = useRef<HTMLDivElement | null>(null);
  const userScrolledUpRef = useRef(false);
  const holdTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const companionRef = useRef(companion);
  const authUserRef = useRef(authUser);

  const settingsPresence = useKeepMountedPresence(settingsOpen, 200);
  const dockControlsPresence = useKeepMountedPresence(controlsOpen, 200);

  useEffect(() => {
    companionRef.current = companion;
  }, [companion]);

  useEffect(() => {
    authUserRef.current = authUser;
  }, [authUser]);

  // Responsive canvas sizing keeping >=50% calm negative space
  useEffect(() => {
    const onResize = () => {
      const hCap = Math.max(220, window.innerHeight - 290);
      const wCap = Math.max(240, window.innerWidth - 36);
      setCanvasSize(Math.min(390, wCap, hCap));
    };
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Theme data-theme sync (light | dark | stealth)
  useEffect(() => {
    const theme = account.themePreference || 'light';
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(LS_ACCOUNT_KEY, JSON.stringify(account));
    } catch {
      // ignore storage errors
    }
  }, [account]);

  // Close settings dropdown or floating selection toolbar on outside click / Escape
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (settingsOpen && settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSettingsOpen(false);
        setSelectedMsgId(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [settingsOpen]);

  // Persist sound mode & apply volume / audio sink
  useEffect(() => {
    try {
      localStorage.setItem(LS_SOUND_MODE_KEY, JSON.stringify(soundMode));
    } catch {
      // ignore
    }
    const el = audioElRef.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!el) return;
    el.volume = soundMode === 'phone' ? 0.42 : 1.0;
    if (typeof el.setSinkId === 'function' && selectedSinkId) {
      el.setSinkId(selectedSinkId).catch(() => {});
    }
  }, [soundMode, selectedSinkId]);

  const refreshAudioDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outs = devices
        .filter((d) => d.kind === 'audiooutput')
        .map((d, i) => ({
          deviceId: d.deviceId,
          label: d.label || `Output ${i + 1}`,
        }));
      setAudioOutputs(outs);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (settingsOpen) {
      refreshAudioDevices();
    }
  }, [settingsOpen, refreshAudioDevices]);

  // Local companion & message persistence
  useEffect(() => {
    try {
      localStorage.setItem(LS_COMPANION_KEY, JSON.stringify(companion));
    } catch {
      // ignore
    }
  }, [companion]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_MESSAGES_KEY, JSON.stringify(messages.slice(-60)));
    } catch {
      // ignore
    }
  }, [messages]);

  // Active time logged counter
  useEffect(() => {
    let cloudTick = 0;
    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      setCompanion((prev) => {
        const next: CompanionProfile = {
          ...prev,
          timeLoggedSeconds: prev.timeLoggedSeconds + 5,
        };
        cloudTick += 1;
        if (authUserRef.current && cloudTick % 9 === 0) {
          updateCloudCompanion(authUserRef.current, next).catch(() => {});
        }
        return next;
      });
    }, 5000);
    return () => window.clearInterval(interval);
  }, []);

  // Firebase Auth & Cloud Hydration
  useEffect(() => {
    const unsub = subscribeAuth(async (user) => {
      setAuthUser(user);
      if (!user) return;
      try {
        const profile = await loadOrCreateUserAccount(user, {
          birthday: account.birthday,
          planTier: account.planTier,
          themePreference: account.themePreference,
          activeCompanionId: companionRef.current.id,
        });
        setAccount(profile);

        const bundle = await loadCloudCompanionBundle(user);
        if (bundle) {
          setCompanion(normalizeCarbonScale(bundle.companion));
          if (bundle.messages.length > 0) {
            setMessages(bundle.messages);
          }
        } else {
          const fresh = { ...companionRef.current, ownerId: user.uid };
          await createCloudCompanion(user, fresh);
          setCompanion(fresh);
        }
      } catch (err) {
        setNotice(err instanceof Error ? err.message : 'Unable to sync cloud profile.');
      }
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persistCompanion = useCallback(async (next: CompanionProfile) => {
    setCompanion(next);
    if (authUserRef.current) {
      try {
        await updateCloudCompanion(authUserRef.current, next);
      } catch {
        // non-blocking sync retry on next turn
      }
    }
  }, []);

  const speakText = useCallback(
    async (text: string, voiceName: CompanionProfile['voiceName'], emotion: CeroEmotion) => {
      if (!text.trim()) return;
      try {
        const res = await fetch('/api/cero/speak', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voiceName, emotion }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          audioBase64?: string;
          mimeType?: string;
          carbonSpent?: number;
        };
        if (data.carbonSpent) {
          setCompanion((prev) => ({
            ...prev,
            carbonBalance: Math.max(0, prev.carbonBalance - data.carbonSpent!),
            carbonAbsorbed: prev.carbonAbsorbed + data.carbonSpent!,
          }));
        }
        if (!data.audioBase64 || !audioElRef.current) return;
        const el = audioElRef.current;
        el.volume = soundMode === 'phone' ? 0.42 : 1.0;
        el.src = `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`;
        setActivity('speaking');
        await el.play().catch(() => {
          setActivity('idle');
        });
      } catch {
        setActivity('idle');
      }
    },
    [soundMode]
  );

  const sendToCero = useCallback(
    async (opts: {
      userMessage?: string;
      imageBase64?: string;
      imageMimeType?: string;
      previewUrl?: string;
      contextMode?: 'chat' | 'camera' | 'tv';
    }) => {
      const cur = companionRef.current;
      if (cur.carbonBalance <= 0) {
        setNotice('Monthly Carbon is empty. Open Settings → Account & Profile to update your plan.');
        return;
      }

      const mode = opts.contextMode || 'chat';
      const displayUserText =
        opts.userMessage?.trim() ||
        (mode === 'tv' ? '(watching TV together)' : '(showed CERO a photo)');

      const userTurn: ChatTurn = {
        id: `u_${Date.now()}`,
        role: 'user',
        text: displayUserText,
        imagePreview: opts.previewUrl,
        createdAt: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, userTurn]);
      if (authUserRef.current) {
        addCloudMessage(authUserRef.current, cur.id, userTurn).catch(() => {});
      }

      setNotice(null);
      setActivity(opts.imageBase64 ? 'watching' : 'thinking');

      try {
        const res = await fetch('/api/cero/interact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            companion: {
              ...cur,
              birthday: account.birthday,
            },
            history: messages.slice(-10).map((m) => ({ role: m.role, text: m.text })),
            userMessage: opts.userMessage,
            imageBase64: opts.imageBase64,
            imageMimeType: opts.imageMimeType,
            contextMode: mode,
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'CERO could not respond.');
        }

        const replyText = String(data.reply || '...').trim();
        const rawEmotion = String(data.emotion || 'curious') as CeroEmotion;
        const emotion: CeroEmotion = VALID_EMOTIONS.includes(rawEmotion) ? rawEmotion : 'curious';
        const carbonSpent = Number(data.carbonSpent || 250);
        const isHorrorScare = Boolean(data.isHorrorScare);

        const shyUntil = isHorrorScare
          ? new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()
          : cur.shyUntil;

        const isStillShy = shyUntil ? new Date(shyUntil).getTime() > Date.now() : false;
        const effectiveEmotion: CeroEmotion =
          isHorrorScare
            ? 'scared'
            : isStillShy && emotion !== 'scared' && emotion !== 'jumpy' && emotion !== 'uninterested'
              ? 'shy'
              : emotion;

        let likedShows = cur.likedShows;
        let dislikedShows = cur.dislikedShows;
        let likedActors = cur.likedActors;
        let dislikedActors = cur.dislikedActors;

        if (data.detectedShow) {
          if (data.opinion === 'like') likedShows = appendUnique(likedShows, data.detectedShow, 20);
          else if (data.opinion === 'dislike') dislikedShows = appendUnique(dislikedShows, data.detectedShow, 20);
        }
        if (data.detectedActor) {
          if (data.opinion === 'like') likedActors = appendUnique(likedActors, data.detectedActor, 20);
          else if (data.opinion === 'dislike') dislikedActors = appendUnique(dislikedActors, data.detectedActor, 20);
        }

        const learnedFacts = appendUnique(cur.learnedFacts, data.learnedFact, 30);

        let armorStyle = cur.armorStyle;
        let periodicElement = cur.periodicElement || 'C';
        let speechArchetype = cur.speechArchetype || 'ariel_spark';
        let eyeCount = cur.eyeCount;
        let auraHex = cur.auraHex;
        let voiceName = cur.voiceName;
        let formTier = cur.formTier;
        let selfUpgrades = cur.selfUpgrades;

        const isNewbornStage = cur.timeLoggedSeconds < 300 && cur.carbonAbsorbed < 1200;

        if (
          !isNewbornStage &&
          typeof data.selfUpgrade?.speechArchetype === 'string' &&
          data.selfUpgrade.speechArchetype
        ) {
          speechArchetype = data.selfUpgrade.speechArchetype;
        }

        let evolvedNow = false;
        if (!isNewbornStage && data.selfUpgrade?.shouldUpgrade) {
          evolvedNow = true;
          if (VALID_ARMOR.includes(data.selfUpgrade.armorStyle)) {
            armorStyle = data.selfUpgrade.armorStyle;
          }
          if (typeof data.selfUpgrade.periodicElement === 'string' && data.selfUpgrade.periodicElement) {
            periodicElement = data.selfUpgrade.periodicElement;
          }
          if (typeof data.selfUpgrade.eyeCount === 'number') {
            eyeCount = Math.max(1, Math.min(3, Math.round(data.selfUpgrade.eyeCount)));
          }
          if (typeof data.selfUpgrade.auraHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(data.selfUpgrade.auraHex)) {
            auraHex = data.selfUpgrade.auraHex;
          }
          if (VALID_VOICES.includes(data.selfUpgrade.voiceName)) {
            voiceName = data.selfUpgrade.voiceName;
          }
          formTier = tierFromArmor(armorStyle, formTier);
          selfUpgrades = appendUnique(
            selfUpgrades,
            data.selfUpgrade.note || `${periodicElement} · ${speechArchetype}`,
            16
          );
        }

        const updated: CompanionProfile = {
          ...cur,
          carbonBalance: Math.max(0, cur.carbonBalance - carbonSpent),
          carbonAbsorbed: cur.carbonAbsorbed + carbonSpent,
          emotionalState: effectiveEmotion,
          shyUntil,
          armorStyle,
          periodicElement,
          speechArchetype,
          eyeCount,
          auraHex,
          voiceName,
          formTier,
          selfUpgrades,
          likedShows,
          dislikedShows,
          likedActors,
          dislikedActors,
          learnedFacts,
          updatedAt: new Date().toISOString(),
        };

        await persistCompanion(updated);
        if (evolvedNow) setSparkKey((k) => k + 1);

        const ceroTurn: ChatTurn = {
          id: `c_${Date.now()}`,
          role: 'cero',
          text: replyText,
          emotion: effectiveEmotion,
          createdAt: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, ceroTurn]);
        if (authUserRef.current) {
          addCloudMessage(authUserRef.current, cur.id, ceroTurn).catch(() => {});
        }

        setReadingAirText(null);
        setActivity('idle');
        await speakText(replyText, voiceName, effectiveEmotion);
      } catch (err) {
        setReadingAirText(null);
        setActivity('idle');
        setNotice(err instanceof Error ? err.message : 'Something interrupted CERO.');
      }
    },
    [account.birthday, messages, persistCompanion, speakText]
  );

  const submitFloatingAirText = useCallback(async () => {
    const trimmed = input.trim();
    if (!trimmed || activity === 'thinking') return;
    setInput('');
    setIsTypingAir(false);
    hiddenInputRef.current?.blur();
    setReadingAirText(trimmed);
    setActivity('thinking');
    await new Promise((resolve) => window.setTimeout(resolve, 680));
    await sendToCero({ userMessage: trimmed, contextMode: 'chat' });
  }, [activity, input, sendToCero]);

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitFloatingAirText();
  };

  const openAirKeyboard = () => {
    userScrolledUpRef.current = false;
    setIsTypingAir(true);
    hiddenInputRef.current?.focus({ preventScroll: true });
  };

  const removeMessageWithUndo = useCallback((id: string) => {
    setSelectedMsgId(null);
    setCollapsingIds((prev) => new Set(prev).add(id));
    window.setTimeout(() => {
      setMessages((prev) => {
        const snapshot = [...prev];
        setUndoState({ message: 'line removed', snapshot });
        return prev.filter((m) => m.id !== id);
      });
      setCollapsingIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }, 180);
  }, []);

  const clearStreamWithUndo = useCallback(() => {
    setSettingsOpen(false);
    setMessages((prev) => {
      if (prev.length === 0) return prev;
      setUndoState({ message: 'words cleared', snapshot: [...prev] });
      return [];
    });
  }, []);

  // Slowly & gently scroll words upwards as the user talks/types
  useEffect(() => {
    const el = wordStreamRef.current;
    if (!el || userScrolledUpRef.current) return;
    let raf = 0;
    let lastTs = performance.now();
    const step = (now: number) => {
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      const target = Math.max(0, el.scrollHeight - el.clientHeight);
      const diff = target - el.scrollTop;
      if (Math.abs(diff) <= 0.6) {
        el.scrollTop = target;
        return;
      }
      el.scrollTop += diff * (1 - Math.exp(-3.4 * dt));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [messages.length, input, activity, readingAirText]);

  // Direct desktop typing straight into the floating air text
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (accountOpen || cameraModalOpen || settingsOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.length === 1 && e.key !== ' ') {
        setIsTypingAir(true);
        hiddenInputRef.current?.focus({ preventScroll: true });
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [accountOpen, cameraModalOpen, settingsOpen]);

  const toggleMic = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      setMicStream(stream);
      setActivity('listening');
      setIsRecording(true);
      audioChunksRef.current = [];

      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setMicStream(null);
        setActivity('thinking');

        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        const reader = new FileReader();
        reader.onload = async () => {
          const dataUrl = String(reader.result || '');
          const base64 = dataUrl.split(',')[1] || '';
          if (!base64) {
            setActivity('idle');
            return;
          }
          try {
            const res = await fetch('/api/cero/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ audioBase64: base64, mimeType }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not hear clearly.');
            if (data.carbonSpent) {
              setCompanion((prev) => ({
                ...prev,
                carbonBalance: Math.max(0, prev.carbonBalance - Number(data.carbonSpent)),
                carbonAbsorbed: prev.carbonAbsorbed + Number(data.carbonSpent),
              }));
            }
            const spoken = String(data.text || '').trim();
            if (spoken) {
              await sendToCero({ userMessage: spoken, contextMode: 'chat' });
            } else {
              setActivity('idle');
            }
          } catch (err) {
            setActivity('idle');
            setNotice(err instanceof Error ? err.message : 'Microphone error.');
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
    } catch {
      setNotice('Microphone permission was denied.');
      setActivity('idle');
      setIsRecording(false);
    }
  };

  const handleThemeChange = (nextTheme: ThemeMode) => {
    setAccount((prev) => ({ ...prev, themePreference: nextTheme }));
    if (authUser) {
      updateUserAccount(authUser, { themePreference: nextTheme }).catch(() => {});
    }
  };

  const handleSelectBluetoothSound = async () => {
    setSoundMode('bluetooth');
    const md = navigator.mediaDevices as MediaDevices & {
      selectAudioOutput?: () => Promise<{ deviceId: string }>;
    };
    if (typeof md?.selectAudioOutput === 'function') {
      try {
        const picked = await md.selectAudioOutput();
        if (picked?.deviceId) setSelectedSinkId(picked.deviceId);
      } catch {
        // user dismissed picker
      }
    }
    await refreshAudioDevices();
  };

  const handleSaveAccount = async (patch: {
    displayName: string;
    birthday: string;
    planTier: PlanTier;
  }) => {
    const birthdayChanged = patch.birthday && patch.birthday !== account.birthday;
    const planChanged = patch.planTier !== account.planTier;
    const newLimit = CARBON_PLANS[patch.planTier].monthlyCarbon;

    setAccount((prev) => ({
      ...prev,
      displayName: patch.displayName,
      birthday: patch.birthday,
      planTier: patch.planTier,
    }));

    if (authUser) {
      await updateUserAccount(authUser, patch);
    }

    const updatedCompanion = { ...companionRef.current };
    if (planChanged) {
      updatedCompanion.carbonMonthlyLimit = newLimit;
      updatedCompanion.carbonBalance = Math.max(updatedCompanion.carbonBalance, newLimit);
    }

    if (birthdayChanged) {
      try {
        const res = await fetch('/api/cero/astrology', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ birthday: patch.birthday }),
        });
        if (res.ok) {
          const astro = await res.json();
          updatedCompanion.sunSign = astro.sunSign;
          updatedCompanion.personalitySummary = astro.personalitySummary;
          if (astro.carbonSpent) {
            updatedCompanion.carbonBalance = Math.max(
              0,
              updatedCompanion.carbonBalance - Number(astro.carbonSpent)
            );
            updatedCompanion.carbonAbsorbed += Number(astro.carbonSpent);
          }
        }
      } catch {
        // non-blocking
      }
    }

    await persistCompanion(updatedCompanion);
    setSparkKey((k) => k + 1);
  };

  const latestCeroReply = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'cero') return messages[i];
    }
    return null;
  }, [messages]);

  const carbonPercent = Math.max(
    0,
    Math.min(100, (companion.carbonBalance / Math.max(1, companion.carbonMonthlyLimit)) * 100)
  );

  const ceroVoice = useMemo(
    () =>
      resolveCeroVoiceAppearance({
        speechArchetype: companion.speechArchetype,
        formTier: companion.formTier,
        sunSign: companion.sunSign,
        emotion: companion.emotionalState,
        timeLoggedSeconds: companion.timeLoggedSeconds,
        carbonAbsorbed: companion.carbonAbsorbed,
      }),
    [
      companion.speechArchetype,
      companion.formTier,
      companion.sunSign,
      companion.emotionalState,
      companion.timeLoggedSeconds,
      companion.carbonAbsorbed,
    ]
  );

  const isWorking = activity === 'thinking' || activity === 'watching';

  return (
    <div
      className="relative min-h-screen w-full flex flex-col justify-between overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        color: 'var(--fg-primary)',
        transition: 'background-color var(--dur-base) var(--ease-spatial), color var(--dur-base) var(--ease-spatial)',
      }}
    >
      <SparkBurstCanvas triggerKey={sparkKey} />

      <audio
        ref={audioCallbackRef}
        onEnded={() => setActivity('idle')}
        onError={() => setActivity('idle')}
        className="hidden"
      />

      {/* Group 1: Calm Minimal Top Bar */}
      <header className="relative z-30 w-full px-4 sm:px-8 pt-5 pb-2">
        <div className="cero-header-well w-full max-w-3xl mx-auto squircle-outer sm:rounded-full px-5 sm:px-6 py-2.5 flex items-center justify-between gap-3 sm:gap-5">
          {/* Tightened Lowercase Heading + Status Dot */}
          <div className="flex items-center gap-2 shrink-0">
            <span
              className="w-2 h-2 rounded-full"
              style={{
                backgroundColor: isWorking ? 'var(--accent-primary)' : 'var(--accent-emerald)',
                boxShadow: isWorking ? 'var(--glow-focus)' : 'var(--glow-emerald)',
              }}
            />
            <h1 className="heading-display text-base sm:text-lg" style={{ color: 'var(--fg-primary)' }}>
              cero
            </h1>
          </div>

          {/* Carbon Tube + Tabular Spring Counter + Asymptotic Progress */}
          <div
            className="flex-1 max-w-xs sm:max-w-sm flex flex-col items-center gap-1"
            title={`${companion.carbonBalance.toLocaleString()} / ${companion.carbonMonthlyLimit.toLocaleString()} Carbon (1 token = 10 Carbon)`}
          >
            <div className="cero-glass-tube w-full h-3.5 rounded-full p-[2px] overflow-hidden">
              <div
                className="cero-carbon-fill h-full rounded-full transition-[width] duration-300"
                style={{ width: `${carbonPercent}%` }}
              />
            </div>
            <div className="w-full flex flex-col items-center gap-0.5">
              <SpringCounter
                value={companion.carbonBalance}
                suffix=" carbon"
                className="micro-meta leading-none"
              />
              <AsymptoticProgressBar active={isWorking} />
            </div>
          </div>

          {/* Floating SnellGlass Controls: 3-Way Theme Switcher + Settings */}
          <div ref={settingsRef} className="relative flex items-center gap-2 shrink-0">
            <ThemeRippleSwitcher
              theme={account.themePreference || 'light'}
              onChange={handleThemeChange}
            />

            <SnellGlass radius={999}>
              <DetentButton
                type="button"
                onClick={() => setSettingsOpen((v) => !v)}
                aria-label="Settings"
                aria-expanded={settingsOpen}
                className="w-9 h-9 rounded-full flex items-center justify-center"
                style={{ color: 'var(--fg-primary)' }}
              >
                <MorphIcon
                  active={settingsOpen}
                  activeIcon={<X className="w-4 h-4" />}
                  idleIcon={<Settings className="w-4 h-4" />}
                />
              </DetentButton>
            </SnellGlass>

            {settingsPresence.mounted && (
              <div
                className="cero-surface-menu motion-starting-popover absolute right-0 top-12 w-64 squircle-outer p-3 text-sm z-40"
                style={{
                  opacity: settingsPresence.visible ? 1 : 0,
                  transform: settingsPresence.visible
                    ? 'translate3d(0, 0, 0) scale(1)'
                    : 'translate3d(0, -6px, 0) scale(0.96)',
                  transition:
                    'opacity var(--dur-base) var(--ease-spatial), transform var(--dur-base) var(--ease-spatial)',
                }}
                role="menu"
              >
                <DetentButton
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    setAccountOpen(true);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 squircle-inner text-left"
                  style={{ color: 'var(--fg-primary)' }}
                >
                  <span className="flex items-center gap-2.5">
                    <UserIcon className="w-4 h-4" style={{ color: 'var(--fg-secondary)' }} />
                    <span className="font-medium text-[13px] lowercase">account &amp; profile</span>
                  </span>
                  <span className="micro-meta truncate max-w-[78px]" style={{ color: 'var(--fg-muted)' }}>
                    {authUser ? account.displayName : 'local'}
                  </span>
                </DetentButton>

                <div className="px-3 pt-2.5 pb-1.5">
                  <p className="micro-meta mb-2" style={{ color: 'var(--fg-muted)' }}>
                    sound output
                  </p>
                  <div className="space-y-1">
                    {(
                      [
                        { id: 'speaker', label: 'speaker', icon: <Volume2 className="w-3.5 h-3.5" />, onClick: () => setSoundMode('speaker') },
                        { id: 'phone', label: 'on the phone', icon: <Phone className="w-3.5 h-3.5" />, onClick: () => setSoundMode('phone') },
                        { id: 'bluetooth', label: 'bluetooth / headphones', icon: <Headphones className="w-3.5 h-3.5" />, onClick: handleSelectBluetoothSound },
                      ] as const
                    ).map((opt) => {
                      const active = soundMode === opt.id;
                      return (
                        <DetentButton
                          key={opt.id}
                          type="button"
                          onClick={opt.onClick}
                          className="w-full flex items-center justify-between px-2.5 py-1.5 squircle-inner text-xs"
                          style={{
                            backgroundColor: active ? 'var(--bg-well)' : 'transparent',
                            color: active ? 'var(--fg-primary)' : 'var(--fg-secondary)',
                          }}
                        >
                          <span className="flex items-center gap-2">
                            {opt.icon}
                            <span>{opt.label}</span>
                          </span>
                          {active && <Check className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />}
                        </DetentButton>
                      );
                    })}

                    {soundMode === 'bluetooth' && audioOutputs.length > 0 && (
                      <div className="pt-1 pl-2 space-y-0.5 max-h-24 overflow-y-auto">
                        {audioOutputs.map((dev) => (
                          <button
                            key={dev.deviceId}
                            type="button"
                            onClick={() => setSelectedSinkId(dev.deviceId)}
                            className="w-full text-left truncate px-2 py-1 rounded text-[11px] cursor-pointer"
                            style={{
                              color:
                                selectedSinkId === dev.deviceId
                                  ? 'var(--fg-primary)'
                                  : 'var(--fg-muted)',
                            }}
                          >
                            {dev.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {messages.length > 0 && (
                  <div className="px-3 pt-2 pb-1 flex justify-end">
                    <HoldToConfirmButton
                      label="clear words"
                      confirmLabel="hold 1s..."
                      onConfirm={clearStreamWithUndo}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Group 2: Calm Negative Space Stage + Elastic Open-Air Word Stream */}
      <main className="relative flex-1 flex flex-col items-center justify-center px-4 pb-2">
        <CeroStageCanvas
          armorStyle={companion.armorStyle}
          eyeCount={companion.eyeCount}
          auraHex={companion.auraHex}
          emotion={companion.emotionalState}
          activity={activity}
          isReading={Boolean((isTypingAir && input.length > 0) || readingAirText)}
          readingProgress={readingAirText ? 0.72 : Math.min(1, input.length / 36)}
          micStream={micStream}
          voiceAudioEl={voiceAudioEl}
          size={canvasSize}
          onTapCero={() => {
            if (latestCeroReply?.text) {
              speakText(latestCeroReply.text, companion.voiceName, companion.emotionalState);
            }
          }}
        />

        <ElasticScrollArea
          ref={wordStreamRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
            userScrolledUpRef.current = distFromBottom > 28;
          }}
          onClick={() => {
            if (isTypingAir) hiddenInputRef.current?.focus({ preventScroll: true });
          }}
          className="-mt-8 sm:-mt-10 relative z-10 w-full max-w-lg h-44 sm:h-52 overflow-y-auto cero-word-stream px-5 flex flex-col"
        >
          <div className="mt-auto pt-16 pb-2 flex flex-col items-center text-center gap-3">
            <EmptyStateTransition
              empty={messages.length === 0 && input.length === 0 && !isWorking}
              title="quiet slate"
              subtitle="tap the glass bubble below to wake cero with your own words."
              actionLabel="say hello"
              onAction={openAirKeyboard}
            >
              <div className="flex flex-col items-center text-center gap-3 w-full">
                {messages.map((m) => {
                  const isSelected = selectedMsgId === m.id;
                  return (
                    <CollapsibleGridRow
                      key={m.id}
                      collapsed={collapsingIds.has(m.id)}
                    >
                      <div className="relative w-full">
                        <FloatingSelectionToolbar open={isSelected}>
                          {m.role === 'cero' && (
                            <ExpandingIconPill
                              type="button"
                              icon={<Volume2 className="w-3.5 h-3.5" />}
                              label="speak"
                              onClick={() => {
                                speakText(m.text, companion.voiceName, companion.emotionalState);
                                setSelectedMsgId(null);
                              }}
                              style={{ color: 'var(--fg-primary)' }}
                            />
                          )}
                          <ExpandingIconPill
                            type="button"
                            icon={
                              <MorphIcon
                                active={copiedId === m.id}
                                activeIcon={<Check className="w-3.5 h-3.5" style={{ color: 'var(--accent-emerald)' }} />}
                                idleIcon={<Copy className="w-3.5 h-3.5" />}
                                className="w-3.5 h-3.5"
                              />
                            }
                            label={copiedId === m.id ? 'copied' : 'copy'}
                            onClick={() => {
                              navigator.clipboard?.writeText(m.text).catch(() => {});
                              setCopiedId(m.id);
                              window.setTimeout(() => setCopiedId(null), 1200);
                            }}
                            style={{ color: 'var(--fg-primary)' }}
                          />
                          <ExpandingIconPill
                            type="button"
                            icon={<Trash2 className="w-3.5 h-3.5" style={{ color: 'var(--accent-crimson)' }} />}
                            label="remove"
                            onClick={() => removeMessageWithUndo(m.id)}
                            style={{ color: 'var(--accent-crimson)' }}
                          />
                        </FloatingSelectionToolbar>

                        <SwipeActionRow
                          actionLabel="remove"
                          onCommitSwipe={() => removeMessageWithUndo(m.id)}
                        >
                          <p
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedMsgId((prev) => (prev === m.id ? null : m.id));
                            }}
                            className={
                              m.role === 'user'
                                ? 'text-2xl sm:text-[29px] leading-snug font-medium break-words max-w-full cursor-pointer select-none px-2 py-0.5'
                                : `${ceroVoice.voiceClass} text-[18px] sm:text-[20px] leading-relaxed font-normal transition-colors duration-500 break-words max-w-full cursor-pointer select-none px-2 py-0.5`
                            }
                            style={m.role === 'user' ? { color: 'var(--fg-primary)' } : undefined}
                          >
                            {m.text}
                          </p>
                        </SwipeActionRow>
                      </div>
                    </CollapsibleGridRow>
                  );
                })}
              </div>
            </EmptyStateTransition>

            {input.length > 0 && (
              <p
                className="text-2xl sm:text-[29px] leading-snug font-medium break-words max-w-full"
                style={{ color: 'var(--fg-primary)' }}
              >
                {input}
              </p>
            )}

            {input.length === 0 && isWorking && (
              <p className={`${ceroVoice.voiceClass} text-base opacity-75`}>
                {activity === 'watching' ? 'looking...' : '...'}
              </p>
            )}
          </div>
        </ElasticScrollArea>

        {notice && (
          <p className="mt-1 text-xs text-center px-4" style={{ color: 'var(--accent-crimson)' }}>
            {notice}
          </p>
        )}
      </main>

      {/* Hidden borderless input for keyboard */}
      <form onSubmit={handleTextSubmit} className="fixed bottom-0 left-0 w-px h-px opacity-0 overflow-hidden">
        <input
          ref={hiddenInputRef}
          type="text"
          enterKeyHint="send"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onBlur={() => {
            if (!input.trim()) setIsTypingAir(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setInput('');
              setIsTypingAir(false);
              hiddenInputRef.current?.blur();
            }
          }}
          aria-label="Talk to CERO"
        />
      </form>

      {/* Group 3: Floating SnellGlass Bottom Action Bar */}
      <footer className="relative z-20 px-4 pb-8 pt-2 flex items-center justify-center">
        <div className="relative flex items-center justify-center gap-4">
          {dockControlsPresence.mounted && (
            <div
              style={{
                opacity: dockControlsPresence.visible ? 1 : 0,
                transform: dockControlsPresence.visible
                  ? 'translate3d(0, 0, 0) scale(1)'
                  : 'translate3d(20px, 0, 0) scale(0.7)',
                transition:
                  'opacity var(--dur-base) var(--ease-spatial), transform var(--dur-base) var(--ease-spatial)',
              }}
            >
              <SnellGlass radius={999}>
                <DetentButton
                  type="button"
                  onClick={toggleMic}
                  aria-label={isRecording ? 'Turn Voice Off' : 'Turn Voice On'}
                  title={isRecording ? 'Voice On (tap to turn off)' : 'Voice Off (tap to turn on)'}
                  className="w-12 h-12 rounded-full flex items-center justify-center"
                  style={{
                    color: isRecording ? 'var(--accent-primary)' : 'var(--fg-primary)',
                    boxShadow: isRecording ? 'var(--glow-focus)' : 'none',
                  }}
                >
                  <MorphIcon
                    active={isRecording}
                    activeIcon={<Mic className="w-5 h-5" />}
                    idleIcon={<MicOff className="w-5 h-5 opacity-70" />}
                    className="w-5 h-5"
                  />
                </DetentButton>
              </SnellGlass>
            </div>
          )}

          <SnellGlass radius={999}>
            <MagneticButton
              type="button"
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={() => {
                longPressFiredRef.current = false;
                if (holdTimerRef.current) window.clearTimeout(holdTimerRef.current);
                holdTimerRef.current = window.setTimeout(() => {
                  longPressFiredRef.current = true;
                  setControlsOpen((v) => !v);
                }, 320);
              }}
              onPointerUp={() => {
                if (holdTimerRef.current) {
                  window.clearTimeout(holdTimerRef.current);
                  holdTimerRef.current = null;
                }
                if (!longPressFiredRef.current) {
                  openAirKeyboard();
                }
              }}
              onPointerCancel={() => {
                if (holdTimerRef.current) {
                  window.clearTimeout(holdTimerRef.current);
                  holdTimerRef.current = null;
                }
              }}
              aria-label="Tap to chat, hold for Voice and Eye"
              title="Tap to chat · Hold for Voice & Eye"
              style={{ touchAction: 'none', color: 'var(--fg-primary)' }}
              className="w-14 h-14 rounded-full flex items-center justify-center select-none"
            >
              <MessageCircle className="w-6 h-6" />
            </MagneticButton>
          </SnellGlass>

          {dockControlsPresence.mounted && (
            <div
              style={{
                opacity: dockControlsPresence.visible ? 1 : 0,
                transform: dockControlsPresence.visible
                  ? 'translate3d(0, 0, 0) scale(1)'
                  : 'translate3d(-20px, 0, 0) scale(0.7)',
                transition:
                  'opacity var(--dur-base) var(--ease-spatial), transform var(--dur-base) var(--ease-spatial)',
              }}
            >
              <SnellGlass radius={999}>
                <DetentButton
                  type="button"
                  onClick={() => {
                    if (eyeActive || cameraModalOpen) {
                      setCameraModalOpen(false);
                      setEyeActive(false);
                    } else {
                      setEyeActive(true);
                      setCameraModalOpen(true);
                    }
                  }}
                  aria-label={eyeActive ? 'Turn Eye Off' : 'Turn Eye On'}
                  title={eyeActive ? 'Eye On (tap to turn off)' : 'Eye Off (tap to turn on)'}
                  className="w-12 h-12 rounded-full flex items-center justify-center"
                  style={{
                    color: eyeActive ? 'var(--accent-cyan)' : 'var(--fg-primary)',
                    boxShadow: eyeActive ? 'var(--glow-focus)' : 'none',
                  }}
                >
                  <MorphIcon
                    active={eyeActive}
                    activeIcon={<Eye className="w-5 h-5" />}
                    idleIcon={<EyeOff className="w-5 h-5 opacity-70" />}
                    className="w-5 h-5"
                  />
                </DetentButton>
              </SnellGlass>
            </div>
          )}
        </div>
      </footer>

      <UndoToast
        open={Boolean(undoState)}
        message={undoState?.message || ''}
        onUndo={() => {
          if (undoState) {
            setMessages(undoState.snapshot);
            setUndoState(null);
          }
        }}
        onExpire={() => setUndoState(null)}
      />

      <AccountModal
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        authUser={authUser}
        account={account}
        companion={companion}
        onSignIn={async () => {
          await signInWithGoogle();
        }}
        onSignOut={async () => {
          await signOutUser();
        }}
        onSaveAccount={handleSaveAccount}
        onClearLearned={(nextFacts) => {
          const updated = { ...companionRef.current, learnedFacts: nextFacts };
          persistCompanion(updated);
        }}
      />

      <CameraModal
        open={cameraModalOpen}
        initialMode="camera"
        onClose={() => {
          setCameraModalOpen(false);
          setEyeActive(false);
        }}
        onSendImage={(payload) =>
          sendToCero({
            userMessage: payload.caption,
            imageBase64: payload.imageBase64,
            imageMimeType: payload.imageMimeType,
            previewUrl: payload.previewUrl,
            contextMode: payload.contextMode,
          })
        }
      />
    </div>
  );
}

export default function App() {
  return (
    <SnellGlassProvider>
      <CeroWorkspace />
    </SnellGlassProvider>
  );
}
