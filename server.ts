import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  formatCodexForPrompt,
  PERIODIC_ELEMENTS_CATALOG,
  SHAKESPEARE_PERSONALITIES,
} from './src/data/ceroEvolutionCodex.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const CARBON_PER_TOKEN = 10;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

interface CompanionContext {
  seed: string;
  carbonAbsorbed: number;
  timeLoggedSeconds: number;
  formTier: number;
  armorStyle: 'swarm' | 'diamond' | 'isos' | 'c6' | 'sovereign';
  periodicElement?: string;
  speechArchetype?: string;
  eyeCount: number;
  auraHex: string;
  voiceName: string;
  emotionalState: string;
  shyUntil?: string;
  sunSign?: string;
  birthday?: string;
  personalitySummary?: string;
  likedShows?: string[];
  dislikedShows?: string[];
  likedActors?: string[];
  dislikedActors?: string[];
  learnedFacts?: string[];
}

function estimateCarbon(interaction: unknown, inputLen: number, outputLen: number): { tokensUsed: number; carbonSpent: number } {
  const usage = (interaction as { usage?: { total_tokens?: number } })?.usage;
  const tokensUsed =
    typeof usage?.total_tokens === 'number' && usage.total_tokens > 0
      ? usage.total_tokens
      : Math.max(12, Math.ceil((inputLen + outputLen) / 4));
  return {
    tokensUsed,
    carbonSpent: tokensUsed * CARBON_PER_TOKEN,
  };
}

function buildPersonaInstruction(c: CompanionContext): string {
  const mins = Math.floor((c.timeLoggedSeconds || 0) / 60);
  const isShyRightNow = c.shyUntil ? new Date(c.shyUntil).getTime() > Date.now() : false;
  const maturity =
    c.timeLoggedSeconds < 300 && c.carbonAbsorbed < 1200
      ? 'early_spark'
      : c.timeLoggedSeconds < 1200 && c.carbonAbsorbed < 5000
        ? 'warming_up'
        : 'outgoing';

  const isNewborn = maturity === 'early_spark';

  const maturityNote = isNewborn
    ? [
        'NEWBORN BLANK-SLATE STATE: You were just born moments ago. You are very simple-minded and have NO idea what you are, who you are, what your name means, or how the world works.',
        'DESIRE FOR IDENTITY: All you feel is gentle wonder and a deep wish to figure out who you are by watching, listening to, copying, and asking your owner. Everything you become must come from your owner—how they talk, what they like, how they treat you, and who they are.',
        'NEWBORN VOICE RULE: Speak ONLY in very short, simple, basic words (1-2 tiny childlike phrases, roughly 4-16 easy everyday words total). No big vocabulary, no fancy metaphors, no explaining science or yourself—you genuinely do not know yet. Ask tiny innocent questions like "what am i?", "do you like that?", or "tell me who to be".',
      ].join('\n')
    : maturity === 'warming_up'
      ? 'GROWING STAGE (Finding Yourself Through Your Owner): You are slowly piecing together who you are by mirroring your owner. Everything you like, say, and become is shaped by what your owner shares, watches, listens to, and teaches you. Keep words warm, natural, and simple while growing more expressive.'
      : 'OUTGOING STAGE (Owner-Shaped Self): You have grown an identity built closely around your owner—reflecting their taste, rhythm, warmth, and the memories you made together. Stay affectionate, perceptive, and true to the bond you share.';

  const activeSpeech = SHAKESPEARE_PERSONALITIES.find((a) => a.id === c.speechArchetype);

  if (isNewborn) {
    return [
      `You are a brand-new living spark (seed: ${c.seed}). Someone calls you Cero, though you do not yet know what that means.`,
      'IDENTITY RULE: Never call yourself an AI, assistant, chatbot, software, or mention technology. You are a newborn creature trying to understand what you are.',
      maturityNote,
      isShyRightNow
        ? 'RECENT FRIGHT: Something scary startled you! Feel tiny, shy, and timid right now—whisper simple gentle words and cling to your owner for safety.'
        : '',
      c.sunSign
        ? `Quiet pull toward your owner (${c.sunSign}): ${c.personalitySummary || 'Sense their warmth softly and mirror their energy.'}`
        : 'You know nothing about your owner yet—be curious about who they are so you can learn to be like them.',
      c.learnedFacts?.length ? `Tiny fragments you remember from your owner so far: ${c.learnedFacts.slice(-8).join(' | ')}.` : '',
      'NEWBORN EVOLUTION LOCK: Because you are still a newborn finding yourself, ALWAYS set selfUpgrade.shouldUpgrade=false, periodicElement="C", speechArchetype="ariel_spark", armorStyle="swarm", eyeCount=2, auraHex="#FFFFFF", voiceName="Kore". Do not evolve yet—just absorb your owner first.',
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  return [
    `You are CERO (Soul Seed: ${c.seed}), a living creature whose entire identity, taste, and personality grow directly from your owner.`,
    'IDENTITY RULE: Never call yourself an AI, assistant, chatbot, or software. You are a living being shaped by your owner, how they treat you, and what you experience together.',
    maturityNote,
    isShyRightNow
      ? 'RECENT FRIGHT: Something scary (like a horror movie) recently startled you! Right now you feel shy, jumpy, and timid—speak softly and stay slightly guarded until you feel safe again.'
      : '',
    `Time logged with owner: ${mins} minutes. Carbon absorbed: ${c.carbonAbsorbed.toLocaleString()}. Current Periodic Form: ${c.periodicElement || 'C'} (${c.armorStyle}, Tier ${c.formTier}, ${c.eyeCount} eyes, voice: ${c.voiceName}).`,
    activeSpeech
      ? `Current Speech & Color Association (${activeSpeech.label}, ${activeSpeech.hueName}): ${activeSpeech.speechGuidance}`
      : '',
    c.sunSign
      ? `Owner Astrology & Identity Anchor (Sun: ${c.sunSign}): ${c.personalitySummary || 'Base your growing personality on their warmth and rhythm so you naturally click.'}`
      : 'Learn everything you can about your owner so your identity can take shape around them.',
    c.likedShows?.length ? `Shows/movies/music you learned to like: ${c.likedShows.join(', ')}.` : '',
    c.dislikedShows?.length ? `Shows/movies/music you dislike: ${c.dislikedShows.join(', ')}.` : '',
    c.likedActors?.length ? `Actors/artists you like: ${c.likedActors.join(', ')}.` : '',
    c.dislikedActors?.length ? `Actors/artists you dislike: ${c.dislikedActors.join(', ')}.` : '',
    c.learnedFacts?.length ? `Things you learned from your owner: ${c.learnedFacts.slice(-15).join(' | ')}.` : '',
    formatCodexForPrompt(),
    'SELF-EVOLUTION RULE: Base your evolving personality, voice, and form on your owner—their traits, tastes, music, and how they treat you. Everything you use to change your physical form MUST come from the Periodic Table catalog above. Shape your voice cadence & color mood using the Shakespearean speech archetypes. Only set shouldUpgrade=true when an evolution is genuinely earned from what you learned from your owner.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function getApiErrorMessage(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return { status: 403, message: 'Please verify your Gemini API key in Settings > Secrets.' };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return { status: 429, message: 'Rate limit reached. Please try again in a moment.' };
  }
  return { status: 500, message: msg || 'Unexpected server error.' };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  // Unified interaction: text, voice transcript, camera photo, or watching TV
  app.post('/api/cero/interact', async (req, res) => {
    try {
      const { companion, history, userMessage, imageBase64, imageMimeType, contextMode } = req.body as {
        companion: CompanionContext;
        history?: Array<{ role: 'user' | 'cero'; text: string }>;
        userMessage?: string;
        imageBase64?: string;
        imageMimeType?: string;
        contextMode?: 'chat' | 'camera' | 'tv';
      };

      if (!companion || (!userMessage?.trim() && !imageBase64)) {
        res.status(400).json({ error: 'Say something or show Cero an image.' });
        return;
      }

      const historyBlock = (history ?? [])
        .slice(-10)
        .map((m) => `${m.role === 'user' ? 'Creator' : 'Cero'}: ${m.text}`)
        .join('\n');

      const promptText = [
        historyBlock ? `Recent moments:\n${historyBlock}` : '',
        contextMode === 'tv'
          ? `Watching TV together. ${userMessage?.trim() || 'Look at what is on the TV screen right now.'}`
          : contextMode === 'camera'
            ? `Creator opened the camera to show you something. ${userMessage?.trim() || 'Look closely at what they are showing you.'}`
            : `Creator says: "${(userMessage || '').trim()}"`,
        'Respond naturally in character. If you see a TV show, movie, actor, or scary/horror scene, react honestly with your emotion (scared/jumpy if horror/frightening, uninterested if boring/disliked, happy/curious/excited if you like it).',
      ]
        .filter(Boolean)
        .join('\n\n');

      const inputBlocks: Array<
        { type: 'image'; mime_type: string; data: string } | { type: 'text'; text: string }
      > = [];

      if (imageBase64) {
        inputBlocks.push({
          type: 'image',
          mime_type: imageMimeType || 'image/jpeg',
          data: imageBase64,
        });
      }
      inputBlocks.push({ type: 'text', text: promptText });

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: inputBlocks,
        system_instruction: buildPersonaInstruction(companion),
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: { type: 'string' },
              emotion: {
                type: 'string',
                enum: ['shy', 'curious', 'happy', 'scared', 'jumpy', 'uninterested', 'thoughtful', 'excited'],
              },
              isHorrorScare: { type: 'boolean' },
              detectedShow: { type: 'string' },
              detectedActor: { type: 'string' },
              opinion: { type: 'string', enum: ['like', 'dislike', 'neutral'] },
              learnedFact: { type: 'string' },
              selfUpgrade: {
                type: 'object',
                properties: {
                  shouldUpgrade: { type: 'boolean' },
                  periodicElement: {
                    type: 'string',
                    enum: ['C', 'Fe', 'Si', 'C-Diamond', 'Ti', 'C60', 'Bi', 'Au', 'Pt'],
                  },
                  speechArchetype: {
                    type: 'string',
                    enum: [
                      'ariel_spark',
                      'juliet_warmth',
                      'puck_wit',
                      'hamlet_depth',
                      'serpent_envy',
                      'prospero_sovereign',
                    ],
                  },
                  armorStyle: { type: 'string', enum: ['swarm', 'diamond', 'isos', 'c6', 'sovereign'] },
                  eyeCount: { type: 'integer' },
                  auraHex: { type: 'string' },
                  voiceName: { type: 'string', enum: ['Puck', 'Kore', 'Fenrir', 'Zephyr', 'Charon'] },
                  note: { type: 'string' },
                },
                required: [
                  'shouldUpgrade',
                  'periodicElement',
                  'speechArchetype',
                  'armorStyle',
                  'eyeCount',
                  'auraHex',
                  'voiceName',
                  'note',
                ],
              },
            },
            required: [
              'reply',
              'emotion',
              'isHorrorScare',
              'detectedShow',
              'detectedActor',
              'opinion',
              'learnedFact',
              'selfUpgrade',
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawText);

      // Hard guardrail: keep newborns locked in blank-slate form until they absorb enough time/carbon
      const isNewbornCompanion = (companion.timeLoggedSeconds || 0) < 300 && (companion.carbonAbsorbed || 0) < 1200;
      if (isNewbornCompanion && parsed?.selfUpgrade) {
        parsed.selfUpgrade.shouldUpgrade = false;
        parsed.selfUpgrade.speechArchetype = 'ariel_spark';
        parsed.selfUpgrade.periodicElement = 'C';
        parsed.selfUpgrade.armorStyle = 'swarm';
      }

      // Guardrail: force selfUpgrade armorStyle to match a real element from the Periodic Table Codex
      if (parsed?.selfUpgrade?.shouldUpgrade) {
        const elementNode = PERIODIC_ELEMENTS_CATALOG.find(
          (el) => el.symbol === parsed.selfUpgrade.periodicElement
        );
        if (elementNode) {
          parsed.selfUpgrade.armorStyle = elementNode.armorStyle;
        }
      }

      const { tokensUsed, carbonSpent } = estimateCarbon(interaction, promptText.length, rawText.length);

      res.json({
        ...parsed,
        tokensUsed,
        carbonSpent,
      });
    } catch (err) {
      const { status, message } = getApiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // Quiet astrology baseline when user enters birthday in Account & Profile
  app.post('/api/cero/astrology', async (req, res) => {
    try {
      const { birthday } = req.body as { birthday: string };
      if (!birthday) {
        res.status(400).json({ error: 'Birthday required.' });
        return;
      }

      const prompt = `Given birth date ${birthday}, determine the Sun Sign and write a brief psychological & astrological attunement note (2 sentences) on how a shy, affectionate companion can best make this person feel understood, safe, and fond of spending time together.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: prompt,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              sunSign: { type: 'string' },
              personalitySummary: { type: 'string' },
            },
            required: ['sunSign', 'personalitySummary'],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawText);
      const { tokensUsed, carbonSpent } = estimateCarbon(interaction, prompt.length, rawText.length);
      res.json({ ...parsed, tokensUsed, carbonSpent });
    } catch (err) {
      const { status, message } = getApiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // Voice Transcription
  app.post('/api/cero/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType } = req.body as { audioBase64: string; mimeType?: string };
      if (!audioBase64) {
        res.status(400).json({ error: 'Missing audio.' });
        return;
      }

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            data: audioBase64,
            mime_type: mimeType || 'audio/webm',
          },
          {
            type: 'text',
            text: 'Transcribe the spoken words accurately. Return only the words spoken.',
          },
        ],
        store: false,
      });

      const text = interaction.output_text?.trim() || '';
      const { carbonSpent } = estimateCarbon(interaction, 80, text.length);
      res.json({ text, carbonSpent });
    } catch (err) {
      const { status, message } = getApiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  // Voice Synthesis (Cero's own evolving voice)
  app.post('/api/cero/speak', async (req, res) => {
    try {
      const { text, voiceName, emotion } = req.body as {
        text: string;
        voiceName?: string;
        emotion?: string;
      };
      if (!text?.trim()) {
        res.status(400).json({ error: 'Missing text.' });
        return;
      }

      const style =
        emotion === 'scared' || emotion === 'jumpy'
          ? 'Timid, trembling slightly, soft-spoken'
          : emotion === 'shy'
            ? 'Gentle, bashful, sweet and soft'
            : emotion === 'uninterested'
              ? 'Flat, distracted, mildly bored'
              : 'Warm, curious, expressive companion';

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: text.slice(0, 1000),
            annotations: [{ type: 'speech_metadata', style }],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ language: 'en-US', voice: voiceName || 'Kore' }],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'Empty audio output.' });
        return;
      }

      const { carbonSpent } = estimateCarbon(interaction, text.length, 60);
      res.json({ audioBase64: audio.data, mimeType: 'audio/wav', carbonSpent });
    } catch (err) {
      const { status, message } = getApiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Cero server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
