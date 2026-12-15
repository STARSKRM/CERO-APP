export type CeroEmotion =
  | 'shy'
  | 'curious'
  | 'happy'
  | 'scared'
  | 'jumpy'
  | 'uninterested'
  | 'thoughtful'
  | 'excited';

export type CeroActivityState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'watching';

export type ArmorStyle = 'swarm' | 'diamond' | 'isos' | 'c6' | 'sovereign';

export type PlanTier = 'spark' | 'core' | 'infinite';

export type SoundMode = 'speaker' | 'phone' | 'bluetooth';

export const CARBON_PLANS: Record<PlanTier, { label: string; monthlyCarbon: number; priceLabel: string }> = {
  spark: { label: 'Starter Spark', monthlyCarbon: 5_000, priceLabel: '$9 / mo' },
  core: { label: 'Magnetic Core', monthlyCarbon: 25_000, priceLabel: '$24 / mo' },
  infinite: { label: 'Deep Carbon', monthlyCarbon: 100_000, priceLabel: '$59 / mo' },
};

export interface UserAccountProfile {
  uid: string;
  displayName: string;
  email?: string;
  birthday: string;
  planTier: PlanTier;
  themePreference: 'light' | 'dark' | 'stealth';
}

export interface CompanionProfile {
  id: string;
  ownerId: string;
  seed: string;
  carbonBalance: number;
  carbonMonthlyLimit: number;
  carbonAbsorbed: number;
  timeLoggedSeconds: number;
  formTier: number; // 1..5
  armorStyle: ArmorStyle;
  periodicElement?: string;
  speechArchetype?: string;
  eyeCount: number; // 1..3
  auraHex: string;
  voiceName: 'Puck' | 'Kore' | 'Fenrir' | 'Zephyr' | 'Charon';
  emotionalState: CeroEmotion;
  shyUntil?: string;
  sunSign?: string;
  personalitySummary?: string;
  selfUpgrades: string[];
  likedShows: string[];
  dislikedShows: string[];
  likedActors: string[];
  dislikedActors: string[];
  learnedFacts: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ChatTurn {
  id: string;
  role: 'user' | 'cero';
  text: string;
  emotion?: CeroEmotion;
  imagePreview?: string;
  createdAt: string;
}

export function generateSeed(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'CERO-';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function createStarterCompanion(ownerId = 'local'): CompanionProfile {
  const now = new Date().toISOString();
  const seed = generateSeed();
  return {
    id: `cero_${seed.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
    ownerId,
    seed,
    carbonBalance: CARBON_PLANS.spark.monthlyCarbon,
    carbonMonthlyLimit: CARBON_PLANS.spark.monthlyCarbon,
    carbonAbsorbed: 0,
    timeLoggedSeconds: 0,
    formTier: 1,
    armorStyle: 'swarm',
    eyeCount: 2,
    auraHex: '#FFFFFF',
    voiceName: 'Kore',
    emotionalState: 'shy',
    selfUpgrades: [],
    likedShows: [],
    dislikedShows: [],
    likedActors: [],
    dislikedActors: [],
    learnedFacts: [],
    createdAt: now,
    updatedAt: now,
  };
}
