import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FileText, Image as ImageIcon, Loader2, Maximize2, Paperclip, X } from 'lucide-react';
import { Modal } from './DashboardUI';
import { attachmentName, formatFileSize, getMessageAttachments, isFreshSource, isPendingMedia, needsMediaPoll, signedSource } from './chatMedia';
import './ChatAttachment.css';
import { isVoiceFile } from './staffMedia';
import './StaffMedia.css';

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
    }, { rootMargin: '0px', threshold: 0 });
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

// Individual attachment renderer; one signed URL per attachment ID.
export default function ChatAttachment({ attachment, download, timedOut = false, onRefresh, refreshing = false }) {
  const [viewRef, visible] = useInView();
  const [source, setSource] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lightbox, setLightbox] = useState(false);
  const sourceRef = useRef(null);
  const controllerRef = useRef(null);
  const retryRef = useRef(0);
  const loadVersion = useRef(0);

  const stored = attachment?.state === 'stored';
  const pending = isPendingMedia(attachment);
  const kind = attachment?.kind;
  const name = attachmentName(attachment, source?.fileName);
  const image = kind === 'image' || kind === 'sticker';
  const size = formatFileSize(attachment?.size_bytes);
  const duration = Number.isFinite(attachment?.duration_seconds) ? Math.round(attachment.duration_seconds) + "s" : "";
  const audioPlayable = kind !== "audio" || typeof document === "undefined" || !attachment?.mime_type || Boolean(document.createElement("audio").canPlayType(attachment.mime_type));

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
      const result = { ...signedSource(response), fileName: response?.file_name || null, version: ++loadVersion.current };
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
          ? <><MediaStatus>Media unavailable. The file is taking longer than expected.</MediaStatus>{onRefresh && <button type="button" className="bb-chat-media-action" disabled={refreshing} onClick={onRefresh}>Refresh media</button>}</>
          : <MediaStatus loading>Downloading media…</MediaStatus>
      ) : attachment?.state === 'rejected' ? (
        <MediaStatus>This file could not be shown. The file type or content may not be supported.</MediaStatus>
      ) : !stored ? (
        <><MediaStatus>Media unavailable.</MediaStatus>{attachment?.state === 'unavailable' && onRefresh && <button type="button" className="bb-chat-media-action" disabled={refreshing} onClick={onRefresh}>Refresh media</button>}</>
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
        <div className="bb-staff-audio-preview">
          <span>{[attachment.voice ? "Voice note" : name, duration, size].filter(Boolean).join(" · ")}</span>
          {audioPlayable && <audio key={source.version} className="bb-chat-audio" src={url} controls preload="metadata" onError={() => mediaError(url)} aria-label={attachment.voice ? "Voice note" : name} />}
          <a className="bb-chat-media-action" href={url} target="_blank" rel="noopener noreferrer" onClick={refreshExpiredLink}>Download audio</a>
        </div>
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

// One shared stack and one bounded metadata poll per message (not per file).
export function ChatMessageMedia({ message, download, refreshMessage }) {
  const attachments = getMessageAttachments(message);
  const pending = needsMediaPoll(message);
  const [viewRef, visible] = useInView();
  const [timedOut, setTimedOut] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [revision, setRevision] = useState(0);
  const attempts = useRef(0);
  const activeRequest = useRef(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      activeRequest.current?.abort();
      activeRequest.current = null;
    };
  }, [message.id]);

  const refresh = useCallback(async () => {
    if (!refreshMessage || activeRequest.current || !mounted.current) return false;
    const controller = new AbortController();
    activeRequest.current = controller;
    try {
      await refreshMessage(message.id, message.seq, controller.signal);
      return !controller.signal.aborted;
    } catch {
      return false;
    } finally {
      if (activeRequest.current === controller) activeRequest.current = null;
    }
  }, [message.id, message.seq, refreshMessage]);

  useEffect(() => {
    if (!pending) {
      attempts.current = 0;
      setTimedOut(false);
    }
  }, [pending]);

  useEffect(() => {
    if (!visible || !pending || !refreshMessage || timedOut) return undefined;
    let alive = true;
    let timer;
    async function tick() {
      if (!alive) return;
      if (document.hidden || activeRequest.current) {
        timer = setTimeout(tick, 3000);
        return;
      }
      if (attempts.current >= 5) { setTimedOut(true); return; }
      attempts.current += 1;
      await refresh();
      if (!alive) return;
      if (attempts.current >= 5) setTimedOut(true);
      else timer = setTimeout(tick, 3000);
    }
    timer = setTimeout(tick, 3000);
    return () => { alive = false; clearTimeout(timer); };
  }, [visible, pending, refreshMessage, refresh, timedOut, revision]);

  async function manualRefresh() {
    if (activeRequest.current || refreshing) return;
    setRefreshing(true);
    try {
      attempts.current = 0;
      setTimedOut(false);
      await refresh();
      if (mounted.current) setRevision(value => value + 1);
    } finally {
      if (mounted.current) setRefreshing(false);
    }
  }

  return (
    <div className="bb-chat-media-stack" ref={viewRef} aria-label="Message attachments">
      {attachments.length ? attachments.map(attachment => (
        <ChatAttachment key={attachment.id} attachment={attachment} download={download}
          timedOut={timedOut} onRefresh={refreshMessage ? manualRefresh : undefined} refreshing={refreshing} />
      )) : <MediaStatus>Media unavailable.</MediaStatus>}
    </div>
  );
}

export function ChatSelectedFile({ file, disabled, busy, onRemove, uploaded, progress }) {
  const [preview, setPreview] = useState('');
  useEffect(() => {
    if (!file || file.restoredAttachment || !String(file.type).startsWith('audio/') || !URL.createObjectURL) { setPreview(''); return undefined; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  if (!file) return null;
  const isImage = String(file.type || '').startsWith('image/');
  const Icon = isImage ? ImageIcon : FileText;
  return <div className="bb-chat-selected-file">
    <span className="bb-chat-file-icon"><Icon size={19} aria-hidden="true" /></span>
    <span className="bb-chat-file-copy">
      <strong>{uploaded?.file_name || file.name || 'Attachment'}</strong>
      <small>{[isVoiceFile(file) ? 'Voice note' : '', file.restoredAttachment ? 'Restored · ready to send' : '', formatFileSize(uploaded?.size_bytes ?? file.size), uploaded?.mime_type, Number.isFinite(uploaded?.duration_seconds) ? Math.round(uploaded.duration_seconds) + 's' : '', busy ? (progress == null ? 'Preparing / sending…' : progress >= 100 ? 'Processing file…' : 'Uploading ' + progress + '%') : ''].filter(Boolean).join(' · ')}</small>
      {preview && <div className="bb-staff-audio-preview"><audio src={preview} controls preload="metadata" aria-label="Preview recording or audio file" /><a href={preview} download={file.name}>Download preview</a></div>}
    </span>
    <button type="button" className="bb-chat-file-remove" aria-label="Remove attachment" title="Remove attachment" disabled={disabled} onClick={onRemove}><X size={17} /></button>
  </div>;
}