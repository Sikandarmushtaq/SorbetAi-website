import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FileText, Image as ImageIcon, Loader2, Maximize2, Paperclip, X } from 'lucide-react';
import { Modal } from './DashboardUI';
import { formatFileSize, isFreshSource, isPendingMedia, signedSource } from './chatMedia';
import './ChatAttachment.css';

function useInView() {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return undefined;
    }
    const observer = new IntersectionObserver(entries => {
      setVisible(entries.some(entry => entry.isIntersecting));
    }, { rootMargin: '80px', threshold: 0 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, visible];
}

function MediaStatus({ children, loading = false }) {
  return <div className="bb-chat-media-status" role="status">
    {loading ? <Loader2 size={17} className="bb-chat-media-spin" aria-hidden="true" /> : <Paperclip size={17} aria-hidden="true" />}
    <span>{children}</span>
  </div>;
}

// Single attachment per message. Key this component by attachment/message ID.
export default function ChatAttachment({ attachment, messageId, seq, download, refreshMessage }) {
  const [viewRef, visible] = useInView();
  const [source, setSource] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [timedOut, setTimedOut] = useState(false);
  const [lightbox, setLightbox] = useState(false);
  const [pollRevision, setPollRevision] = useState(0);
  const sourceRef = useRef(null);
  const controllerRef = useRef(null);
  const retryRef = useRef(0);
  const loadVersion = useRef(0);
  const attemptsRef = useRef(0);

  const stored = attachment?.state === 'stored';
  const pending = isPendingMedia(attachment);
  const kind = attachment?.kind;
  const name = attachment?.file_name || (kind === 'sticker' ? 'Sticker' : 'Attachment');
  const image = kind === 'image' || kind === 'sticker';
  const size = formatFileSize(attachment?.size_bytes);

  const fetchUrl = useCallback(async (force = false) => {
    if (!stored || !attachment?.id || !download) return;
    if (!force && isFreshSource(sourceRef.current)) return;
    if (!force) retryRef.current = 0;
    if (controllerRef.current) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const response = await download(attachment.id, controller.signal);
      if (controller.signal.aborted) return;
      const result = { ...signedSource(response), version: ++loadVersion.current };
      sourceRef.current = result;
      setSource(result);
    } catch (failure) {
      if (!controller.signal.aborted) {
        sourceRef.current = null;
        setSource(null);
        setLightbox(false);
        setError(failure?.status === 409 ? 'Media is not ready yet.' : 'Media unavailable.');
      }
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        if (!controller.signal.aborted) setLoading(false);
      }
    }
  }, [attachment?.id, download, stored]);

  useEffect(() => {
    if (visible && stored) fetchUrl();
  }, [visible, stored, fetchUrl]);

  // Abort pending media fetches when the bubble/thread unmounts or state changes.
  useEffect(() => () => {
    controllerRef.current?.abort();
    controllerRef.current = null;
  }, [attachment?.id, stored]);

  useEffect(() => {
    if (!stored) {
      sourceRef.current = null;
      setSource(null);
      setLoading(false);
      setLightbox(false);
      setError('');
    }
  }, [stored]);

  // Pending inbound files do not necessarily create a new conversation event.
  // Reload this existing message every ~3s while visible, at most five times.
  useEffect(() => {
    if (!visible || !pending || !refreshMessage || timedOut) return undefined;
    let active = true;
    let timer;
    const controller = new AbortController();
    async function tick() {
      if (!active) return;
      if (document.hidden) { timer = setTimeout(tick, 3000); return; }
      if (attemptsRef.current >= 5) { setTimedOut(true); return; }
      attemptsRef.current += 1;
      try { await refreshMessage(messageId, seq, controller.signal); } catch { /* bounded retry */ }
      if (!active) return;
      if (attemptsRef.current >= 5) setTimedOut(true);
      else timer = setTimeout(tick, 3000);
    }
    timer = setTimeout(tick, 3000);
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [visible, pending, refreshMessage, messageId, seq, timedOut, pollRevision]);

  function mediaError(url) {
    if (sourceRef.current?.url !== url || controllerRef.current) return;
    if (retryRef.current < 1) {
      retryRef.current += 1;
      fetchUrl(true);
    } else {
      sourceRef.current = null;
      setSource(null);
      setLightbox(false);
      setError('Media unavailable.');
    }
  }

  function manualRetry() {
    retryRef.current = 0;
    fetchUrl(true);
  }

  // File URLs are used directly by the browser; never attach our JWT to them.
  function refreshExpiredLink(event) {
    if (isFreshSource(sourceRef.current)) return;
    event.preventDefault();
    fetchUrl(true);
  }

  function openPreview() {
    if (!isFreshSource(sourceRef.current)) fetchUrl(true);
    setLightbox(true);
  }

  const url = source?.url;
  return (
    <div className="bb-chat-media" ref={viewRef}>
      {pending ? (
        timedOut
          ? <><MediaStatus>Media unavailable.</MediaStatus><button type="button" className="bb-chat-media-action" onClick={() => { attemptsRef.current = 0; setTimedOut(false); setPollRevision(n => n + 1); }}>Retry</button></>
          : <MediaStatus loading>Downloading media…</MediaStatus>
      ) : attachment?.state === 'rejected' ? (
        <MediaStatus>Media could not be shown.</MediaStatus>
      ) : !stored ? (
        <MediaStatus>Media unavailable.</MediaStatus>
      ) : error ? (
        <><MediaStatus>{error}</MediaStatus><button type="button" className="bb-chat-media-action" disabled={loading} onClick={manualRetry}>Retry</button></>
      ) : !url ? (
        <MediaStatus loading={loading}>{loading ? 'Loading media…' : name}</MediaStatus>
      ) : image ? (
        <button type="button" className={`bb-chat-image-button${kind === 'sticker' ? ' bb-chat-sticker' : ''}`} onClick={openPreview} aria-label={`Preview ${name}`}>
          <img key={source.version} src={url} alt={name} decoding="async" loading="lazy" onError={() => mediaError(url)} referrerPolicy="no-referrer" />
          <span className="bb-chat-image-expand"><Maximize2 size={15} aria-hidden="true" /></span>
        </button>
      ) : kind === 'video' ? (
        <video key={source.version} className="bb-chat-video" src={url} controls preload="metadata" playsInline onError={() => mediaError(url)} aria-label={name} />
      ) : kind === 'audio' ? (
        <audio key={source.version} className="bb-chat-audio" src={url} controls preload="metadata" onError={() => mediaError(url)} aria-label={name} />
      ) : (
        <a className="bb-chat-file-card" href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" onClick={refreshExpiredLink}>
          <span className="bb-chat-file-icon"><FileText size={21} /></span>
          <span className="bb-chat-file-copy"><strong>{name}</strong><small>{[size, loading ? 'Refreshing link…' : 'Open / download'].filter(Boolean).join(' · ')}</small></span>
          <Download size={17} aria-hidden="true" />
        </a>
      )}

      {url && image && lightbox && (
        <Modal title={name} onClose={() => setLightbox(false)}
          footer={<a className="bb-chat-media-action" href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" onClick={refreshExpiredLink}><Download size={16} /> Open / download</a>}>
          <img key={source.version} className="bb-chat-lightbox-image" src={url} alt={name} referrerPolicy="no-referrer" onError={() => mediaError(url)} />
        </Modal>
      )}
    </div>
  );
}

export function ChatSelectedFile({ file, disabled, busy, onRemove }) {
  if (!file) return null;
  const isImage = String(file.type || '').startsWith('image/');
  const Icon = isImage ? ImageIcon : FileText;
  return <div className="bb-chat-selected-file">
    <span className="bb-chat-file-icon"><Icon size={19} aria-hidden="true" /></span>
    <span className="bb-chat-file-copy">
      <strong>{file.name || 'Attachment'}</strong>
      <small>{busy ? 'Sending attachment…' : formatFileSize(file.size)}</small>
    </span>
    <button type="button" className="bb-chat-file-remove" aria-label="Remove attachment" title="Remove attachment" disabled={disabled} onClick={onRemove}><X size={17} /></button>
  </div>;
}