import {
  type Cue, type SpeechLanguage, scribeUrl, pcmRate, sessionSeconds,
  lipAt, maxSpeech, pcmSamples, silent, speechChunks, timedCues,
} from '../../lib/voice-audio';

export type VoiceState = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'working' | 'muted';
type Handlers = {
  update: (state: VoiceState) => void;
  partial: (text: string) => void;
  end: (error?: string) => void;
  reply: (text: string, signal: AbortSignal) => Promise<string>;
};

async function post(body: object, signal?: AbortSignal) {
  const response = await fetch('/api/voice', {
    method: 'POST', body: JSON.stringify(body), headers: {'Content-Type': 'application/json'},
    signal, keepalive: !signal,
  });
  if (!response.ok) throw new Error('Voice request failed.');
  return response;
}

/** One playback queue per turn. Timing follows audio on the device, including
 * network gaps, rather than the arrival time of a transcript or HTTP packet. */
export class Playback {
  private nodes = new Set<AudioBufferSourceNode>();
  private cues: Cue[] = [];
  private analyser: AnalyserNode;
  private samples = new Float32Array(512);

  constructor(private context: AudioContext, output: GainNode) {
    this.analyser = context.createAnalyser();
    this.analyser.fftSize = this.samples.length;
    this.analyser.connect(output);
  }

  frame() {
    if (!this.nodes.size) return silent;
    this.analyser.getFloatTimeDomainData(this.samples);
    const level = Math.sqrt(this.samples.reduce((sum, n) => sum + n * n, 0) / this.samples.length);
    const time = this.context.getOutputTimestamp?.().contextTime ?? this.context.currentTime;
    while (this.cues.length && this.cues[0].end < time) this.cues.shift();
    return lipAt(this.cues, time, level);
  }

  stop() {
    for (const node of this.nodes) {
      node.stop();
      node.disconnect();
    }
    this.analyser.disconnect();
    this.nodes.clear();
    this.cues.length = 0;
  }

  async play(stream: ReadableStream<Uint8Array>, signal: AbortSignal, started: () => void) {
    let next = 0, elapsed = 0;
    let last: Promise<void> | undefined;
    for await (const chunk of speechChunks(stream)) {
      if (signal.aborted) return;
      const samples = pcmSamples(chunk.audio_base64);
      const buffer = this.context.createBuffer(1, samples.length, pcmRate);
      buffer.copyToChannel(samples, 0);
      const node = this.context.createBufferSource();
      node.buffer = buffer;
      node.connect(this.analyser);
      this.nodes.add(node);
      last = new Promise(resolve => {
        node.onended = () => {
          node.disconnect();
          this.nodes.delete(node);
          resolve();
        };
      });
      const start = Math.max(next, this.context.currentTime + 0.035);
      this.cues.push(...timedCues(chunk.normalized_alignment ?? chunk.alignment, start, buffer.duration, elapsed));
      node.start(start);
      if (!elapsed) started();
      next = start + buffer.duration;
      elapsed += buffer.duration;
    }
    if (!last) throw new Error('No speech received.');
    await last;
  }
}

/** Keep the microphone, the Scribe socket and all in-flight turns tied to one
 * explicit user gesture. No background listening or transparent reconnect. */
export class VoiceSession {
  private context = new AudioContext();
  private output = this.context.createGain();
  private lifetime = new AbortController();
  private socket?: WebSocket;
  private mic?: MediaStream;
  private capture?: AudioWorkletNode;
  private session?: string;
  private connectedAt?: number;
  private timer?: number;
  private muted = false;
  private playback?: Playback;
  private turn?: AbortController;

  constructor(private agent: string, private language: SpeechLanguage, private handlers: Handlers) {
    this.output.connect(this.context.destination);
  }

  frame() { return this.playback?.frame() ?? silent; }
  volume(value: number) { this.output.gain.setTargetAtTime(value, this.context.currentTime, 0.02); }

  mute(value: boolean) {
    this.muted = value;
    this.mic?.getAudioTracks().forEach(track => { track.enabled = !value; });
    this.handlers.partial('');
    if (!this.turn) this.handlers.update(value ? 'muted' : 'listening');
  }

  interrupt() {
    this.turn?.abort();
    this.turn = undefined;
    this.playback?.stop();
    this.playback = undefined;
    this.handlers.update(this.muted ? 'muted' : 'listening');
  }

  stop(error?: string) {
    if (this.lifetime.signal.aborted) return;
    this.lifetime.abort();
    window.clearTimeout(this.timer);
    this.interrupt();
    this.mic?.getTracks().forEach(track => track.stop());
    this.capture?.port.close();
    this.capture?.disconnect();
    this.socket?.close();
    void this.context.close().catch(() => {});
    if (this.session) {
      const elapsed = this.connectedAt ? (performance.now() - this.connectedAt) / 1000 : 0;
      const seconds = Math.min(sessionSeconds, Math.round(elapsed));
      void post({action: 'stop', agent: this.agent, session: this.session, seconds}).catch(() => {});
    }
    this.handlers.end(error);
  }

  async start() {
    const {signal} = this.lifetime;
    try {
      this.handlers.update('connecting');
      await this.context.resume();
      if (signal.aborted) return;
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: {channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true},
      });
      if (signal.aborted) {
        mic.getTracks().forEach(track => track.stop());
        return;
      }
      this.mic = mic;
      mic.getAudioTracks()[0].onended = () => this.stop('Microphone disconnected. Continue in text.');
      this.timer = window.setTimeout(() => this.stop('Voice connection timed out. Try again or use text.'), 20000);
      await this.context.audioWorklet.addModule('/avatars/voice-capture.js');
      if (signal.aborted) return;
      const capture = this.capture = new AudioWorkletNode(this.context, 'radmio-capture');
      this.context.createMediaStreamSource(mic).connect(capture);
      // The processor writes no output samples. This keeps it in the render graph.
      capture.connect(this.context.destination);
      const response = await post({action: 'start', agent: this.agent}, signal);
      const {token, session} = await response.json();
      if (signal.aborted) return;
      this.session = session;
      const socket = this.socket = new WebSocket(scribeUrl(token, this.language));
      socket.onclose = () => this.stop('Voice connection ended. You can restart or use text.');
      socket.onerror = () => this.stop('Could not connect to ElevenLabs. Continue in text.');
      socket.onmessage = event => {
        if (signal.aborted) return;
        try {
          const {message_type: type, text, error} = JSON.parse(event.data);
          if (type === 'session_started') {
            window.clearTimeout(this.timer);
            this.connectedAt = performance.now();
            this.timer = window.setTimeout(() => this.stop('Five-minute session complete. Start again to continue.'), sessionSeconds * 1000);
            this.handlers.update('listening');
          } else if (error || type === 'error') {
            this.stop('Transcription unavailable. Check ElevenLabs permissions or use text.');
          } else if (!this.muted && typeof text === 'string' && text.trim()) {
            if (type === 'partial_transcript') {
              if (this.turn) this.interrupt();
              this.handlers.partial(text.slice(-250));
            } else if (type === 'committed_transcript') {
              this.handlers.partial('');
              void this.respond(text.trim());
            }
          }
        } catch { this.stop('Invalid transcription stream. Continue in text.'); }
      };
      capture.port.onmessage = event => {
        if (signal.aborted || socket.readyState !== WebSocket.OPEN || !this.connectedAt) return;
        if (socket.bufferedAmount > 128000) return this.stop('Connection too slow for live audio. Continue in text.');
        const pcm = new Uint8Array(event.data);
        if (this.muted) pcm.fill(0);
        socket.send(JSON.stringify({
          message_type: 'input_audio_chunk', sample_rate: 16000,
          audio_base_64: btoa(String.fromCharCode(...pcm)),
        }));
      };
    } catch (error) {
      const denied = error instanceof DOMException && error.name === 'NotAllowedError';
      this.stop(denied ? 'Microphone access denied. Allow it in browser settings or use text.'
        : 'Voice unavailable. Check microphone, provider and usage limits, or continue in text.');
    }
  }

  private async respond(text: string) {
    this.interrupt();
    const turn = this.turn = new AbortController();
    this.handlers.update('thinking');
    try {
      const reply = await this.handlers.reply(text, turn.signal);
      if (turn.signal.aborted) return;
      this.handlers.update('working');
      const response = await post({
        action: 'speak', agent: this.agent, language: this.language,
        session: this.session, answer: reply.slice(0, maxSpeech),
      }, turn.signal);
      if (!response.body || turn.signal.aborted) return;
      const player = this.playback = new Playback(this.context, this.output);
      await player.play(response.body, turn.signal, () => this.handlers.update('speaking'));
      if (!turn.signal.aborted) this.interrupt();
    } catch {
      if (!turn.signal.aborted) this.stop('Could not complete the spoken turn. Check the chat and continue in text.');
    }
  }
}
