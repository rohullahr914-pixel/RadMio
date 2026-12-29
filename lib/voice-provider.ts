import { RequestError } from './beta-access';
import { type SpeechLanguage, pcmRate, sessionSeconds, maxSpeech } from './voice-audio';

export function usageCost(rate: string | undefined, units: number) {
  if (!rate?.trim()) return null;
  const amount = Number(rate) * units;
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

async function eleven(path: string, signal: AbortSignal, body?: object) {
  const key = process.env.ELEVENLABS_API_KEY?.trim();
  if (!key) throw new RequestError('ElevenLabs is not configured. Use text chat.', 503);
  const response = await fetch('https://api.elevenlabs.io/v1/' + path, {
    method: 'POST', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(body ? 40000 : 10000)]),
    headers: {'xi-api-key': key, 'Content-Type': 'application/json'},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw new RequestError('ElevenLabs declined the request. Check permissions, voice and quota.', 502);
  }
  return response;
}

export async function scribeToken(signal: AbortSignal) {
  const res = await eleven('single-use-token/realtime_scribe?max_session_duration_seconds=' + sessionSeconds, signal);
  const {token} = await res.json();
  if (typeof token !== 'string' || !token || token === process.env.ELEVENLABS_API_KEY) {
    throw new RequestError('Failed to start transcription.', 502);
  }
  return token;
}

export function validVoice(voiceId: string) {
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(voiceId)) {
    throw new RequestError('Ask your administrator to assign a voice to this agent.', 409);
  }
}

export async function synthesize(voiceId: string, answer: string, language: SpeechLanguage, signal: AbortSignal) {
  validVoice(voiceId);
  if (!answer.trim() || answer.length > maxSpeech) throw new RequestError('No recent spoken reply.', 409);
  // Flash does not support Persian. Route Persian to Eleven v3 instead.
  const model = language === 'fa' ? 'eleven_v3' : 'eleven_flash_v2_5';
  const response = await eleven(
    'text-to-speech/' + voiceId + '/stream/with-timestamps?output_format=pcm_' + pcmRate, signal,
    {model_id: model, text: answer, language_code: language},
  );
  const billed = Number(response.headers.get('x-character-count') ?? response.headers.get('character-count'));
  const characters = Number.isSafeInteger(billed) && billed > 0 ? billed : Array.from(answer).length;
  return {stream: response.body!, model, characters};
}
