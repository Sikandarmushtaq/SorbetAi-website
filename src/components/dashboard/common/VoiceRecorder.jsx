import { useEffect, useRef, useState } from 'react';
import { Mic, Square, X } from 'lucide-react';
import { markVoiceFile, voiceLimit } from './staffMedia';
import './StaffMedia.css';

export default function VoiceRecorder({ gates, disabled, onFile }) {
  const max = voiceLimit(gates);
  const [devices, setDevices] = useState([]);
  const [device, setDevice] = useState('');
  const [stage, setStage] = useState('idle');
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const live = useRef({ generation: 0, stream: null, recorder: null, timer: null });
  const onFileRef = useRef(onFile);
  onFileRef.current = onFile;
  function stopResources(session) {
    clearInterval(session.timer);
    session.timer = null;
    session.stream?.getTracks().forEach(track => track.stop());
    session.stream = null;
  }
  useEffect(() => {
    const session = live.current;
    return () => {
      session.generation++;
      if (session.recorder?.state === 'recording') session.recorder.stop();
      stopResources(session);
    };
  }, []);
  useEffect(() => {
    if (max && !disabled) return;
    const session = live.current;
    session.generation++;
    if (session.recorder?.state === 'recording') session.recorder.stop();
    stopResources(session);
    setStage('idle');
  }, [max, disabled]);

  async function start() {
    if (!max || disabled || stage !== 'idle') return;
    const session = live.current;
    const generation = ++session.generation;
    setError('');
    setStage('requesting');
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('Voice recording requires a supported browser and HTTPS or localhost.');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: device ? { deviceId: { exact: device } } : true });
      if (session.generation !== generation) { stream.getTracks().forEach(track => track.stop()); return; }
      session.stream = stream;
      const inputs = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      if (session.generation !== generation) return;
      setDevices(inputs.filter(item => item.kind === 'audioinput'));
      const recorder = new MediaRecorder(stream);
      session.recorder = recorder;
      const chunks = [];
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        if (session.generation !== generation) { stream.getTracks().forEach(track => track.stop()); return; }
        stopResources(session);
        setStage('idle');
        const type = recorder.mimeType || chunks[0]?.type || 'audio/webm';
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        const file = markVoiceFile(new File(chunks, 'voice-note.' + ext, { type }));
        if (file.size) onFileRef.current(file);
        else setError('No audio recorded. Please try again.');
      };
      recorder.onerror = () => {
        if (session.generation !== generation) return;
        session.generation++;
        stopResources(session);
        setStage('idle');
        setError('Recording failed. Try again.');
      };
      recorder.start();
      const started = performance.now();
      setElapsed(0);
      setStage('recording');
      session.timer = setInterval(() => {
        const seconds = (performance.now() - started) / 1000;
        setElapsed(Math.min(max, Math.floor(seconds)));
        if (seconds >= Math.max(0, max - 0.15) && recorder.state === 'recording') recorder.stop();
      }, 100);
    } catch (failure) {
      if (session.generation !== generation) return;
      stopResources(session);
      setStage('idle');
      setError(failure?.name === 'NotAllowedError' ? 'Microphone permission was denied.' : failure?.name === 'NotFoundError' ? 'No microphone found.' : failure.message || 'Unable to record audio.');
    }
  }
  function cancel() {
    const session = live.current;
    session.generation++;
    if (session.recorder?.state === 'recording') session.recorder.stop();
    stopResources(session);
    setStage('idle');
  }
  if (!max) return null;
  return <div className="bb-staff-voice">
    {stage === 'idle' ? <>
      {devices.length > 0 && <select aria-label="Microphone" value={device} onChange={event => setDevice(event.target.value)} disabled={disabled}>
        <option value="">Default microphone</option>
        {devices.map((item, index) => <option key={item.deviceId} value={item.deviceId}>{item.label || 'Microphone ' + (index + 1)}</option>)}
      </select>}
      <button type="button" className="bb-staff-record" title="Record voice note" aria-label="Record voice note" disabled={disabled} onClick={start}><Mic size={18} /></button>
    </> : <>
      <span role="status">{stage === 'requesting' ? 'Waiting for microphone…' : 'Recording ' + elapsed + ' / ' + max + 's'}</span>
      {stage === 'recording' && <button type="button" className="bb-staff-record" title="Finish recording" aria-label="Finish recording" onClick={() => { if (live.current.recorder?.state === 'recording') live.current.recorder.stop(); }}><Square size={16} /></button>}
      <button type="button" className="bb-staff-record" title="Discard recording" aria-label="Discard recording" onClick={cancel}><X size={16} /></button>
    </>}
    {error && <span role="alert">{error}</span>}
  </div>;
}   