'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleStop, Mic, MicOff, Pause, PhoneOff, Volume2 } from 'lucide-react';
import { languages, silent, type SpeechLanguage } from '../../lib/voice-audio';
import { VoiceSession, type VoiceState } from './voice-session';
import './voice.css';

const Avatar = dynamic(() => import('./Avatar'), {
  ssr: false, loading: () => <span className="voice-loading" role="status">Preparing 3D…</span>,
});

type Props = {
  agent: string; avatar: string; voiceId: string; enabled: boolean; busy: boolean;
  onMessage: (text: string, signal?: AbortSignal) => Promise<string>;
  onState: (state: string) => void;
};

export function VoiceStage(props: Props) {
  return <Stage key={[props.agent, props.avatar, props.voiceId, props.enabled].join(':')} {...props}/>;
}

function Stage({agent, avatar, voiceId, enabled, busy, onMessage, onState}: Props) {
  const [fallback, setFallback] = useState(!avatar);
  const [status, setStatus] = useState<VoiceState>('idle');
  const [muted, setMuted] = useState(false);
  const [level, setLevel] = useState(0.8);
  const [language, setLanguage] = useState<SpeechLanguage>('en');
  const [partial, setPartial] = useState('');
  const [message, setMessage] = useState('');
  const session = useRef<VoiceSession | null>(null);
  const reply = useRef(onMessage);
  const active = status !== 'idle';
  const state = !active && busy ? 'working' : status;
  const available = enabled && !!voiceId && process.env.NEXT_PUBLIC_ENABLE_LEGACY_CALLS==="true";
  const unavailable = useCallback(() => setFallback(true), []);
  const lips = useCallback(() => session.current?.frame() ?? silent, []);
  useEffect(() => { reply.current = onMessage; }, [onMessage]);
  useEffect(() => { onState(state); }, [state, onState]);

  useEffect(() => {
    const hidden = () => {
      if (document.hidden) session.current?.stop('Voice stopped while this tab was hidden.');
    };
    const stop = () => session.current?.stop();
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', stop);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', stop);
      stop();
    };
  }, []);

  function start() {
    if (!available || session.current || busy) return;
    setMessage('');
    try {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) {
        throw new Error('Voice unavailable.');
      }
      const call = new VoiceSession(agent, language, {
        update: setStatus, partial: setPartial,
        end: error => {
          session.current = null;
          setMuted(false);
          setStatus('idle');
          setPartial('');
          setMessage(error || '');
        },
        reply: (text, signal) => reply.current(text, signal),
      });
      session.current = call;
      call.volume(level);
      void call.start();
    } catch { setMessage('Voice requires HTTPS and a browser with microphone support. Continue in text.'); }
  }

  return <section className="voice-stage" aria-label="Agent voice and avatar">
    <div className="voice-screen" data-state={state}>
      {fallback
        ? <div className="voice-monogram" aria-hidden="true">{agent.charAt(0).toUpperCase()}</div>
        : <Avatar path={avatar} motion={{state, lips}} onFallback={unavailable}/>}
      <span className="voice-status" role="status"><i/>{state}</span>
      {fallback && <span className="voice-mode">{avatar ? '2D fallback' : 'No avatar assigned'}</span>}
      {partial && <span className="voice-partial" dir="auto">{partial}</span>}
    </div>
    <div className="voice-bar">
      {!active ? <button type="button" className="primary" disabled={!available || busy} onClick={start}>
        <Mic size={16}/> Start voice
      </button> : <>
        <button type="button" className="secondary voice-end" onClick={() => session.current?.stop()}>
          <PhoneOff size={16}/> End
        </button>
        <button type="button" className="secondary" aria-pressed={muted} title={muted ? 'Unmute microphone' : 'Mute microphone'}
          aria-label={muted ? 'Unmute microphone' : 'Mute microphone'} disabled={status === 'connecting'}
          onClick={() => {session.current?.mute(!muted); setMuted(!muted);}}>
          {muted ? <MicOff size={16}/> : <Mic size={16}/>}
        </button>
        {['thinking', 'working', 'speaking'].includes(status) &&
          <button type="button" className="secondary" aria-label="Interrupt reply" title="Interrupt reply" onClick={() => session.current?.interrupt()}>
            {status === 'speaking' ? <Pause size={16}/> : <CircleStop size={16}/>}
          </button>}
      </>}
      {!active && <select aria-label="Spoken language" value={language} onChange={e => setLanguage(e.target.value as SpeechLanguage)}>
        {Object.entries(languages).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
      </select>}
      <label className="voice-volume"><Volume2 size={16} aria-hidden="true"/>
        <input aria-label="Playback volume" type="range" min="0" max="1" step="0.01" value={level} onChange={e => {
          const volume = Number(e.target.value);
          session.current?.volume(volume);
          setLevel(volume);
        }}/>
      </label>
    </div>
    <p className="voice-description" role={message ? 'alert' : undefined}>
      {message || (!available ? 'Listen to completed reports in Command Center.' : !enabled ? 'Text mode. Voice requires a live workspace with ElevenLabs access.'
        : !voiceId ? 'Text mode. Assign a voice in the agent profile to enable calls.'
        : active ? (muted ? 'Microphone muted.' : 'Speak to interrupt. End the call to stop the microphone.')
        : 'Starting voice sends audio and replies to ElevenLabs. Transcripts are saved in chat. Up to 5 minutes per call.')}
    </p>
  </section>;
}
