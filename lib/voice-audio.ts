/** Browser + server contract. No provider credentials or node imports here. */
export const sessionSeconds = 300;
export const languages = {
  en: 'English', fa: 'فارسی', ar: 'العربية', es: 'Español', fr: 'Français',
  de: 'Deutsch', it: 'Italiano', pt: 'Português', hi: 'हिन्दी', ja: '日本語',
};
export type SpeechLanguage = keyof typeof languages;
export const pcmRate = 24000;
export const maxSpeech = 1200;

export function scribeUrl(token: string, language: SpeechLanguage) {
  const params = new URLSearchParams({
    token, language_code: language, model_id: 'scribe_v2_realtime',
    audio_format: 'pcm_16000', commit_strategy: 'vad', vad_silence_threshold_secs: '0.75',
  });
  return 'wss://api.elevenlabs.io/v1/speech-to-text/realtime?' + params;
}

export function pcmSamples(raw: string) {
  const binary = atob(raw);
  if (binary.length % 2) throw new Error('Incomplete audio sample.');
  const output = new Float32Array(binary.length / 2);
  for (let i = 0; i < output.length; i++) {
    const word = binary.charCodeAt(2 * i) | (binary.charCodeAt(2 * i + 1) << 8);
    output[i] = (word >= 32768 ? word - 65536 : word) / 32768;
  }
  return output;
}

export type Timing = {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
};
type Chunk = {audio_base64: string; alignment?: Timing | null; normalized_alignment?: Timing | null};
export type Cue = {start: number; end: number; shape: number};

/** Oculus/Rocketbox order. The provider gives graphemes, not true phonemes. */
export function viseme(input: string) {
  const c = input.toLowerCase().normalize('NFD').replace(/\p{Mark}/gu, '');
  if (/^[pbmپبم]/u.test(c)) return 1;
  if (/^[fvف]/u.test(c)) return 2;
  if (/^(th|ذ|ث)/u.test(c)) return 3;
  if (/^[dtدطتض]/u.test(c)) return 4;
  if (/^[kgqخغکكگق]/u.test(c)) return 5;
  if (/^(sh|ch|[jճچجشژ])/u.test(c)) return 6;
  if (/^[sxczسصزظ]/u.test(c)) return 7;
  if (/^[nlنل]/u.test(c)) return 8;
  if (/^[rر]/u.test(c)) return 9;
  if (/^[ahااحهعあア]/u.test(c)) return 10;
  if (/^[eえエ]/u.test(c)) return 11;
  if (/^[iyیيいイ]/u.test(c)) return 12;
  if (/^[oおオ]/u.test(c)) return 13;
  if (/^[uwوうウ]/u.test(c)) return 14;
  return /^[\p{L}\p{N}]/u.test(c) ? 10 : 0;
}

/** Convert chunk-relative alignment (or absolute offsets) to Web Audio time. */
export function timedCues(timing: Timing | null | undefined, start: number, duration: number, elapsed: number): Cue[] {
  if (!timing?.characters?.length) return [];
  const starts = timing.character_start_times_seconds;
  const ends = timing.character_end_times_seconds;
  if (starts?.length !== timing.characters.length || ends?.length !== starts.length) return [];
  const offset = elapsed && ends[ends.length - 1] > duration + 0.05 && starts[0] >= elapsed - 0.1 ? elapsed : 0;
  return timing.characters.flatMap((c, i) => {
    const from = Math.max(0, starts[i] - offset);
    const until = Math.min(duration, ends[i] - offset);
    if (!(until > from)) return [];
    const pair = c + (timing.characters[i + 1] || '');
    const shape = /^(ch|sh|th)$/i.test(pair) ? viseme(pair) : viseme(c);
    return [{start: start + from, end: start + until, shape}];
  });
}

export type LipFrame = {shape: number; strength: number};
export const silent: LipFrame = {shape: 0, strength: 0};
export function lipAt(cues: Cue[], time: number, level: number): LipFrame {
  const cue = cues.find(item => item.start <= time && time < item.end);
  if (cue?.shape === 0 || (!cue && level < 0.01)) return silent;
  // Allow closures on quiet consonants, with a jaw-only fallback for unaligned audio.
  return {shape: cue?.shape ?? 10, strength: Math.min(0.95, (cue ? 0.35 : 0) + level * 4)};
}

/** NDJSON may split a line, including a Unicode character, across network reads. */
export async function* speechChunks(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    while (true) {
      const {value, done} = await reader.read();
      pending += decoder.decode(value, {stream: !done});
      const lines = pending.split('\n');
      pending = done ? '' : lines.pop()!;
      if (pending.length > 4_000_000) throw new Error('Invalid audio stream.');
      for (const line of lines) {
        if (!line.trim()) continue;
        const chunk: Chunk = JSON.parse(line);
        if (typeof chunk.audio_base64 !== 'string') throw new Error('Missing audio chunk.');
        if (chunk.audio_base64) yield chunk;
      }
      if (done) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
