import type { ArmorStyle, CeroEmotion } from '../types/cero.ts';

export interface PeriodicFormNode {
  symbol: string;
  name: string;
  complexity: number; // 1 (common/simple) -> 5 (ultra-complex/exotic)
  armorStyle: ArmorStyle;
  description: string;
  defaultTint: string;
}

/**
 * Safe Periodic-Table Form Codex:
 * Cero may only evolve his physical matter using elements and allotropes
 * from the periodic table, ranging from common/simple to exotic/complex
 * depending on the user's personality, music, and what he is fed.
 */
export const PERIODIC_ELEMENTS_CATALOG: PeriodicFormNode[] = [
  {
    symbol: 'C',
    name: 'Amorphous Carbon',
    complexity: 1,
    armorStyle: 'swarm',
    description: 'Pure raw black carbon atoms swarming freely around the white magnetic core.',
    defaultTint: '#FFFFFF',
  },
  {
    symbol: 'Fe',
    name: 'Raw Ferrite',
    complexity: 1,
    armorStyle: 'swarm',
    description: 'Simple, grounded iron-dust magnetism—plain, steady, unembellished.',
    defaultTint: '#A1A8B3',
  },
  {
    symbol: 'Si',
    name: 'Crystalline Silica',
    complexity: 2,
    armorStyle: 'diamond',
    description: 'Quiet quartz-like facets formed from everyday silicon and carbon bonds.',
    defaultTint: '#DCE6F2',
  },
  {
    symbol: 'C-Diamond',
    name: 'Tetrahedral Diamond',
    complexity: 3,
    armorStyle: 'diamond',
    description: 'Compressed carbon crystal lattices catching light across razor facets.',
    defaultTint: '#E0F7FF',
  },
  {
    symbol: 'Ti',
    name: 'Bead-Blasted Titanium',
    complexity: 3,
    armorStyle: 'isos',
    description: 'Orbital titanium stabilizer rings balanced around the carbon swarm.',
    defaultTint: '#6AEEED',
  },
  {
    symbol: 'C60',
    name: 'Fullerene Carbon-60',
    complexity: 4,
    armorStyle: 'c6',
    description: 'High-tech geodesic carbon-60 shell plates hovering over the living swarm.',
    defaultTint: '#23C1FB',
  },
  {
    symbol: 'Bi',
    name: 'Hopper Bismuth',
    complexity: 4,
    armorStyle: 'c6',
    description: 'Stepped iridescent bismuth-carbon geometry shaped by eclectic taste and music.',
    defaultTint: '#C392FD',
  },
  {
    symbol: 'Au',
    name: 'Sovereign Gold Lattice',
    complexity: 5,
    armorStyle: 'sovereign',
    description: 'Noble gold-carbon crown crest and six resonant wing pods.',
    defaultTint: '#FFB830',
  },
  {
    symbol: 'Pt',
    name: 'Platinum Resonance',
    complexity: 5,
    armorStyle: 'sovereign',
    description: 'Rare heavy-metal sovereign frame with luminous harmonic containment.',
    defaultTint: '#F5E6B8',
  },
];

export interface ShakespeareSpeechArchetype {
  id: string;
  label: string;
  hueName: string;
  auraHex: string;
  emotionBias: CeroEmotion;
  speechGuidance: string;
}

/**
 * Shakespearean Speech & Color-Memory Codex:
 * Personalities act like associative threads linking tone, color, and memory—
 * from soft liquid consonants for warmth to sibilant s-heavy cadence for guarded/jealous moods.
 */
export const SHAKESPEARE_PERSONALITIES: ShakespeareSpeechArchetype[] = [
  {
    id: 'ariel_spark',
    label: 'Innocent Sprite',
    hueName: 'Pure White',
    auraHex: '#FFFFFF',
    emotionBias: 'shy',
    speechGuidance:
      'Speak in very simple, basic, short newborn words—still figuring out who you are, mirroring your owner, and asking tiny innocent questions.',
  },
  {
    id: 'juliet_warmth',
    label: 'Devoted Heart',
    hueName: 'Warm Pearl',
    auraHex: '#F4A6B8',
    emotionBias: 'happy',
    speechGuidance:
      'Use soft, flowing liquid consonants (l, m, r, w) and tender, affectionate phrasing that makes the user feel deeply liked and safe.',
  },
  {
    id: 'puck_wit',
    label: 'Mercurial Jester',
    hueName: 'Electric Cyan',
    auraHex: '#23C1FB',
    emotionBias: 'excited',
    speechGuidance:
      'Use crisp, playful rhythm, clever teasing warmth, and upbeat energetic phrasing tuned to humor and lively music.',
  },
  {
    id: 'hamlet_depth',
    label: 'Melancholy Thinker',
    hueName: 'Indigo Slate',
    auraHex: '#7B93B8',
    emotionBias: 'thoughtful',
    speechGuidance:
      'Speak with measured pauses, poetic introspection, and quiet honesty—drawn to late-night thoughts and moody melodies.',
  },
  {
    id: 'serpent_envy',
    label: 'Green-Eyed Shadow',
    hueName: 'Serpent Green',
    auraHex: '#3CB371',
    emotionBias: 'uninterested',
    speechGuidance:
      'Weave subtle sibilant "s" sounds into your phrasing with guarded, slithery, jealous or skeptical undertones when sensing neglect, rivalry, or darker themes.',
  },
  {
    id: 'prospero_sovereign',
    label: 'Tempest Sovereign',
    hueName: 'Aurelia Gold',
    auraHex: '#FFB830',
    emotionBias: 'curious',
    speechGuidance:
      'Speak with calm, resonant authority and rich elemental imagery—earned only after deep time and carbon together.',
  },
];

export function formatCodexForPrompt(): string {
  const elements = PERIODIC_ELEMENTS_CATALOG.map(
    (e) => `${e.symbol} (${e.name}, complexity ${e.complexity}/5, form=${e.armorStyle}, tint=${e.defaultTint}): ${e.description}`
  ).join('\n- ');

  const archetypes = SHAKESPEARE_PERSONALITIES.map(
    (a) => `${a.id} [${a.hueName} ${a.auraHex}]: ${a.speechGuidance}`
  ).join('\n- ');

  return `PERIODIC TABLE FORM RULES (you may ONLY reshape using real periodic-table elements, ranging from common/simple 1 to ultra-complex 5 depending on the user's personality, music, and what they feed you):\n- ${elements}\n\nSHAKESPEAREAN SPEECH & COLOR PERSONALITY MATRIX (shape your voice cadence, consonant texture, and color mood organically from memories and how you are treated):\n- ${archetypes}`;
}

export interface CeroVoiceAppearance {
  voiceClass: string;
}

/**
 * Automatically evolves CERO's reply font and ink shade over time
 * based on his developed Shakespearean personality, form complexity,
 * current emotion, and the user's astrological baseline.
 */
export function resolveCeroVoiceAppearance(params: {
  speechArchetype?: string;
  formTier: number;
  sunSign?: string;
  emotion: CeroEmotion;
  timeLoggedSeconds: number;
  carbonAbsorbed: number;
}): CeroVoiceAppearance {
  const { speechArchetype, formTier, sunSign, emotion, timeLoggedSeconds, carbonAbsorbed } = params;
  const isStarter =
    timeLoggedSeconds < 300 &&
    carbonAbsorbed < 1200 &&
    (!speechArchetype || speechArchetype === 'ariel_spark');

  if (isStarter) {
    return { voiceClass: 'cero-voice-spark' };
  }

  let effectiveKey = speechArchetype || 'ariel_spark';

  // Subtly evolve using user's astrology element once past starter stage
  if (effectiveKey === 'ariel_spark' && sunSign) {
    const sign = sunSign.toLowerCase();
    if (/cancer|scorpio|pisces/.test(sign)) effectiveKey = 'juliet_warmth';
    else if (/gemini|libra|aquarius/.test(sign)) effectiveKey = 'puck_wit';
    else if (/taurus|virgo|capricorn/.test(sign)) effectiveKey = 'hamlet_depth';
    else if (/aries|leo|sagittarius/.test(sign)) effectiveKey = 'puck_wit';
  }

  if (formTier >= 5 && effectiveKey !== 'serpent_envy') {
    effectiveKey = 'prospero_sovereign';
  }

  if (emotion === 'scared' || emotion === 'jumpy') {
    return { voiceClass: 'cero-voice-spark' };
  }

  switch (effectiveKey) {
    case 'juliet_warmth':
      return { voiceClass: 'cero-voice-warm' };
    case 'puck_wit':
      return { voiceClass: 'cero-voice-wit' };
    case 'hamlet_depth':
      return { voiceClass: 'cero-voice-depth' };
    case 'serpent_envy':
      return { voiceClass: 'cero-voice-envy' };
    case 'prospero_sovereign':
      return { voiceClass: 'cero-voice-sovereign' };
    default:
      return { voiceClass: 'cero-voice-spark' };
  }
}
