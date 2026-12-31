import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  Film,
  Image as ImageIcon,
  Monitor,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import {
  EmptyState,
  FieldInput,
  FieldSelect,
  FieldTextarea,
  FormField,
  Panel,
} from "../common/DashboardUI";
import { useOptionalDashboardToast } from "../common/DashboardToastProvider";
import { socialCommentsApi } from "../../../services/dashboard/social-comments.api";
import "./SocialPostComposer.css";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_VIDEO_BYTES = 19 * 1024 * 1024; // 19 MB
const MAX_IMAGES = 10;

const COMMON_TIMEZONES = [
  Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  "Asia/Karachi",
  "Asia/Dubai",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles",
  "UTC",
].filter((v, i, arr) => v && arr.indexOf(v) === i);

function formatOffsetIso(localDateTimeStr, timeZone) {
  // localDateTimeStr = "YYYY-MM-DDTHH:mm" interpreted in `timeZone`
  if (!localDateTimeStr || !localDateTimeStr.includes("T")) return "";
  const [datePart, timePart] = localDateTimeStr.split("T");
  const [y, m, d] = datePart.split("-").map(Number);
  const [hh, mm] = timePart.split(":").map(Number);
  if (!y || !m || !d) return "";

  const utcGuess = new Date(Date.UTC(y, m - 1, d, hh, mm, 0));
  const tzParts = new Intl.DateTimeFormat("en-US", {
    timeZone: timeZone || "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  })
    .formatToParts(utcGuess)
    .reduce((acc, p) => {
      acc[p.type] = p.value;
      return acc;
    }, {});

  const asUtc = Date.UTC(
    Number(tzParts.year),
    Number(tzParts.month) - 1,
    Number(tzParts.day),
    Number(tzParts.hour === "24" ? 0 : tzParts.hour),
    Number(tzParts.minute),
    Number(tzParts.second),
  );
  const offsetMinutes = Math.round((asUtc - utcGuess.getTime()) / 60000);
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  const offH = String(Math.floor(abs / 60)).padStart(2, "0");
  const offM = String(abs % 60).padStart(2, "0");
  const offsetStr = offsetMinutes === 0 ? "Z" : `${sign}${offH}:${offM}`;
  return `${datePart}T${timePart}:00${offsetStr}`;
}

function parseHashtags(raw) {
  return String(raw || "")
    .split(/[\s,]+/)
    .map((t) => t.replace(/^#+/, "").trim())
    .filter(Boolean)
    .slice(0, 30);
}

function formatHashtagsForPreview(list) {
  return list.length ? list.map((h) => `#${h}`).join(" ") : "";
}

export default function SocialPostComposer({
  connections,
  canPublish,
  isWorkspaceOwner,
  publicationRefreshTick,
  onReloadConnections,
  onDisabled,
}) {
  const toast = useOptionalDashboardToast();
  const fileInputRef = useRef(null);
  const localPreviewsRef = useRef(new Map());

  const publishableAccounts = useMemo(
    () =>
      (connections || []).filter(
        (c) => c?.capabilities?.publish_post?.available === true,
      ),
    [connections],
  );

  const [drafts, setDrafts] = useState([]);
  const [draftsFilter, setDraftsFilter] = useState("");
  const [loadingDrafts, setLoadingDrafts] = useState(true);
  const [publishingDisabled, setPublishingDisabled] = useState(false);

  // Active draft state
  const [activeDraft, setActiveDraft] = useState(null);
  const [title, setTitle] = useState("");
  const [selectedTargets, setSelectedTargets] = useState([]);
  const [customizePerPlatform, setCustomizePerPlatform] = useState(false);
  const [captionFb, setCaptionFb] = useState("");
  const [captionIg, setCaptionIg] = useState("");
  const [hashtagsRaw, setHashtagsRaw] = useState("");
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleLocal, setScheduleLocal] = useState("");
  const [timezone, setTimezone] = useState(COMMON_TIMEZONES[0] || "UTC");

  // Local media preview URLs (API gives no link to uploaded file)
  const [previewUrls, setPreviewUrls] = useState({});
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [mediaError, setMediaError] = useState("");

  // AI Captions
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiLanguage, setAiLanguage] = useState("");
  const [aiTone, setAiTone] = useState("");
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiGeneration, setAiGeneration] = useState(null);

  // Preview toolbar
  const [previewPlatform, setPreviewPlatform] = useState("facebook");
  const [previewDevice, setPreviewDevice] = useState("desktop");

  // Mutations & Publications
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [approving, setApproving] = useState(false);
  const [publications, setPublications] = useState([]);
  const [retryingPubId, setRetryingPubId] = useState("");

  const hasInstagramTarget = useMemo(
    () =>
      selectedTargets.some((id) => {
        const acc = publishableAccounts.find((c) => c.id === id);
        return acc?.platform === "instagram";
      }),
    [selectedTargets, publishableAccounts],
  );

  // Cleanup object URLs on unmount
  useEffect(() => {
    const map = localPreviewsRef.current;
    return () => {
      map.forEach((url) => URL.revokeObjectURL(url));
      map.clear();
    };
  }, []);

  const loadDrafts = useCallback(
    async (signal) => {
      setLoadingDrafts(true);
      try {
        const res = await socialCommentsApi.listDrafts(
          { status: draftsFilter || undefined, limit: 50 },
          signal,
        );
        if (signal?.aborted) return;
        const list = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
        setDrafts(list);
        setPublishingDisabled(false);
      } catch (err) {
        if (signal?.aborted || err.code === "REQUEST_CANCELLED") return;
        if (
          err?.code === "SOCIAL_503_UNAVAILABLE" &&
          err?.data?.reason === "post_publishing_disabled"
        ) {
          setPublishingDisabled(true);
          onDisabled?.();
          return;
        }
        toast?.error("Could not load drafts", "Please try again.");
      } finally {
        if (!signal?.aborted) setLoadingDrafts(false);
      }
    },
    [draftsFilter, onDisabled, toast],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadDrafts(controller.signal);
    return () => controller.abort();
  }, [loadDrafts]);

  const loadPublications = useCallback(async (draftId, signal) => {
    if (!draftId) {
      setPublications([]);
      return;
    }
    try {
      const res = await socialCommentsApi.listPublications({ draft_id: draftId }, signal);
      if (signal?.aborted) return;
      const list = Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
      setPublications(list);
    } catch {
      /* ignore transient poll failures */
    }
  }, []);

  // Poll publications every 5 seconds while draft is publishing
  useEffect(() => {
    if (!activeDraft?.id) return undefined;
    const controller = new AbortController();
    loadPublications(activeDraft.id, controller.signal);

    if (activeDraft.status !== "publishing") {
      return () => controller.abort();
    }
    const timer = setInterval(async () => {
      try {
        const [freshDraft] = await Promise.all([
          socialCommentsApi.getDraft(activeDraft.id, controller.signal),
          loadPublications(activeDraft.id, controller.signal),
        ]);
        if (!controller.signal.aborted && freshDraft?.id) {
          setActiveDraft(freshDraft);
          if (freshDraft.status !== "publishing") loadDrafts();
        }
      } catch {
        /* ignore */
      }
    }, 5000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [activeDraft?.id, activeDraft?.status, loadPublications, loadDrafts]);

  // Reload on social.publication.updated WebSocket event
  useEffect(() => {
    if (!publicationRefreshTick) return;
    loadDrafts();
    if (activeDraft?.id) {
      socialCommentsApi
        .getDraft(activeDraft.id)
        .then((fresh) => fresh?.id && setActiveDraft(fresh))
        .catch(() => {});
      loadPublications(activeDraft.id);
    }
  }, [publicationRefreshTick, activeDraft?.id, loadDrafts, loadPublications]);

  function openDraftInEditor(draft) {
    setActiveDraft(draft);
    setTitle(draft.title || "");
    setSelectedTargets(
      Array.isArray(draft.targets) ? draft.targets.map((t) => t.connection_id) : [],
    );
    setCaptionFb(draft.caption_facebook || "");
    setCaptionIg(draft.caption_instagram || "");
    setCustomizePerPlatform(
      Boolean(draft.caption_instagram && draft.caption_instagram !== draft.caption_facebook),
    );
    setHashtagsRaw(Array.isArray(draft.hashtags) ? draft.hashtags.join(" ") : "");
    setScheduleEnabled(Boolean(draft.scheduled_at));
    setTimezone(draft.timezone || COMMON_TIMEZONES[0] || "UTC");
    setAiGeneration(null);
    setMediaError("");
  }

  function resetComposer() {
    setActiveDraft(null);
    setTitle("");
    setSelectedTargets([]);
    setCustomizePerPlatform(false);
    setCaptionFb("");
    setCaptionIg("");
    setHashtagsRaw("");
    setScheduleEnabled(false);
    setScheduleLocal("");
    setAiGeneration(null);
    setMediaError("");
    setPublications([]);
  }

  function confirmScheduledEdit() {
    if (activeDraft?.status !== "scheduled") return true;
    return window.confirm(
      "The post will no longer be scheduled. Do you want to continue editing?",
    );
  }

  function buildDraftBody() {
    const hashtags = parseHashtags(hashtagsRaw);
    return {
      title: title.trim() || undefined,
      caption_facebook: captionFb,
      caption_instagram: customizePerPlatform ? captionIg : "",
      hashtags,
      targets: selectedTargets.map((connection_id) => ({ connection_id })),
      timezone,
    };
  }

  async function ensureDraftSaved({ skipScheduleConfirm = false } = {}) {
    if (!canPublish) return null;
    if (!skipScheduleConfirm && !confirmScheduledEdit()) return null;
    setSaving(true);
    try {
      const body = buildDraftBody();
      const saved = activeDraft?.id
        ? await socialCommentsApi.updateDraft(activeDraft.id, body)
        : await socialCommentsApi.createDraft(body);
      setActiveDraft(saved);
      loadDrafts();
      return saved;
    } catch (err) {
      if (err?.code === "SOCIAL_502_META_API_ERROR") {
        toast?.error(
          "Could not update scheduled post",
          "Facebook did not delete the scheduled post. It will still go out. Please try again.",
        );
      } else if (err?.code === "SOCIAL_409_DRAFT_STATE") {
        toast?.info("Draft state changed", "Reloading draft.");
        if (activeDraft?.id) {
          socialCommentsApi.getDraft(activeDraft.id).then(openDraftInEditor).catch(() => {});
        }
      } else {
        toast?.error("Could not save draft", "Please check your fields and try again.");
      }
      return null;
    } finally {
      setSaving(false);
    }
  }

  function validateFileBeforeUpload(file, currentMedia) {
    const isImage = file.type === "image/jpeg" || file.type === "image/png";
    const isVideo = file.type === "video/mp4" || file.type === "video/quicktime";

    if (!isImage && !isVideo) {
      return "Unsupported file type. Use JPEG/PNG images or MP4/MOV video.";
    }
    if (isImage && hasInstagramTarget && file.type !== "image/jpeg") {
      return "Instagram only accepts JPEG images (PNG is not allowed for Instagram).";
    }
    if (isImage && file.size > MAX_IMAGE_BYTES) {
      return "Image is too large. Maximum size is 10 MB.";
    }
    if (isVideo && file.size > MAX_VIDEO_BYTES) {
      return "Video is too large. Maximum size is 19 MB.";
    }
    const existingImages = currentMedia.filter((m) => m.media_type === "image").length;
    const existingVideos = currentMedia.filter((m) => m.media_type === "video").length;
    if (isImage && existingVideos > 0) {
      return "You cannot mix images and video in the same post.";
    }
    if (isVideo && (existingImages > 0 || existingVideos > 0)) {
      return "Only one video is allowed, without images.";
    }
    if (isImage && existingImages >= MAX_IMAGES) {
      return "Maximum 10 images per post.";
    }
    return "";
  }

  async function handleFilesSelected(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length || !canPublish) return;
    setMediaError("");
    if (!confirmScheduledEdit()) return;

    let draft = activeDraft;
    if (!draft?.id) {
      draft = await ensureDraftSaved({ skipScheduleConfirm: true });
      if (!draft?.id) return;
    }

    setUploadingMedia(true);
    try {
      let current = draft;
      for (const file of files) {
        const currentMedia = Array.isArray(current.media) ? current.media : [];
        const errText = validateFileBeforeUpload(file, currentMedia);
        if (errText) {
          setMediaError(errText);
          toast?.error("File rejected", errText);
          continue;
        }
        const localUrl = URL.createObjectURL(file);
        const updated = await socialCommentsApi.uploadDraftMedia(current.id, file);
        const newList = Array.isArray(updated?.media) ? updated.media : [];
        const added = newList[newList.length - 1];
        if (added?.id) {
          localPreviewsRef.current.set(added.id, localUrl);
          setPreviewUrls((old) => ({ ...old, [added.id]: localUrl }));
        } else {
          URL.revokeObjectURL(localUrl);
        }
        current = updated;
        setActiveDraft(updated);
      }
      loadDrafts();
    } catch {
      toast?.error("Upload failed", "Could not upload media file.");
    } finally {
      setUploadingMedia(false);
    }
  }

  async function handleUpdateMediaOrder(nextMedia) {
    if (!activeDraft?.id || !canPublish) return;
    if (!confirmScheduledEdit()) return;
    try {
      const updated = await socialCommentsApi.updateDraft(activeDraft.id, {
        media: nextMedia,
      });
      setActiveDraft(updated);
      loadDrafts();
    } catch {
      toast?.error("Could not update media", "Please try again.");
    }
  }

  async function handleGenerateAiCaptions() {
    if (!canPublish || aiGenerating) return;
    let draft = activeDraft;
    if (!draft?.id) {
      draft = await ensureDraftSaved();
      if (!draft?.id) return;
    }
    setAiGenerating(true);
    try {
      const res = await socialCommentsApi.generateDraftCaptions(draft.id, {
        ...(aiPrompt.trim() ? { prompt: aiPrompt.trim().slice(0, 1000) } : {}),
        ...(aiLanguage.trim() ? { language: aiLanguage.trim().slice(0, 32) } : {}),
        ...(aiTone.trim() ? { tone: aiTone.trim().slice(0, 40) } : {}),
      });
      setAiGeneration(res);
    } catch (err) {
      if (err?.code === "RATE_LIMIT_429") {
        toast?.info("AI limit reached", "The AI limit for today is reached.");
      } else {
        toast?.error("AI captions unavailable", "Please try again.");
      }
    } finally {
      setAiGenerating(false);
    }
  }

  async function handleChooseAiOption(index) {
    if (!activeDraft?.id || !aiGeneration?.id) return;
    if (!confirmScheduledEdit()) return;
    try {
      const updated = await socialCommentsApi.chooseDraftCaption(
        activeDraft.id,
        aiGeneration.id,
        index,
      );
      openDraftInEditor(updated);
      loadDrafts();
      toast?.success("Caption applied", "AI caption was added to your draft.");
    } catch {
      toast?.error("Could not apply caption", "Please try again.");
    }
  }

  async function handleApproveDraft() {
    if (!activeDraft?.id || !isWorkspaceOwner || approving) return;
    setApproving(true);
    try {
      const updated = await socialCommentsApi.approveDraft(activeDraft.id);
      setActiveDraft(updated);
      loadDrafts();
      toast?.success("Draft approved", "This AI-generated draft is now approved.");
    } catch {
      toast?.error("Approval failed", "Only the workspace owner can approve AI drafts.");
    } finally {
      setApproving(false);
    }
  }

  async function handleUnschedule() {
    if (!activeDraft?.id || submitting) return;
    setSubmitting(true);
    try {
      await socialCommentsApi.unscheduleDraft(activeDraft.id);
      const fresh = await socialCommentsApi.getDraft(activeDraft.id);
      openDraftInEditor(fresh);
      loadDrafts();
      toast?.success("Unscheduled", "Draft moved back to draft state.");
    } catch (err) {
      if (err?.code === "SOCIAL_502_META_API_ERROR") {
        toast?.error(
          "Facebook did not cancel",
          "Facebook did not delete the scheduled post. It will still go out. Please try again.",
        );
      } else {
        toast?.error("Could not unschedule", "Reloading draft.");
        socialCommentsApi.getDraft(activeDraft.id).then(openDraftInEditor).catch(() => {});
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePublishOrSchedule() {
    if (!canPublish || submitting) return;
    if (!selectedTargets.length) {
      toast?.error("Select an account", "Choose at least one Facebook or Instagram account.");
      return;
    }

    const currentMedia = Array.isArray(activeDraft?.media) ? activeDraft.media : [];
    if (hasInstagramTarget && currentMedia.length === 0) {
      toast?.error("Media required", "Instagram posts require at least one JPEG image or MP4/MOV video.");
      return;
    }
    if (!hasInstagramTarget && currentMedia.length === 0 && !captionFb.trim()) {
      toast?.error("Add content", "Write a caption or add media before publishing.");
      return;
    }

    let scheduledIso = "";
    if (scheduleEnabled) {
      scheduledIso = formatOffsetIso(scheduleLocal, timezone);
      if (!scheduledIso) {
        toast?.error("Set date and time", "Choose a valid schedule date and time.");
        return;
      }
      if (new Date(scheduledIso).getTime() < Date.now() + 2 * 60 * 1000) {
        toast?.error("Time too early", "Scheduled time must be at least 2 minutes ahead.");
        return;
      }
    }

    const saved = await ensureDraftSaved({ skipScheduleConfirm: true });
    if (!saved?.id) return;

    if (saved.ai_generated && !saved.approval_valid) {
      toast?.info("Owner approval required", "Waiting for the workspace owner's approval.");
      return;
    }

    setSubmitting(true);
    const idempotencyKey = crypto.randomUUID();
    try {
      const pubs = scheduleEnabled
        ? await socialCommentsApi.scheduleDraft(
            saved.id,
            { scheduled_at: scheduledIso, timezone },
            idempotencyKey,
          )
        : await socialCommentsApi.publishDraft(saved.id, idempotencyKey);

      setPublications(Array.isArray(pubs) ? pubs : []);
      const fresh = await socialCommentsApi.getDraft(saved.id);
      setActiveDraft(fresh);
      loadDrafts();
      toast?.success(
        scheduleEnabled ? "Post scheduled" : "Publishing started",
        scheduleEnabled
          ? "Your post has been scheduled."
          : "Your post is being sent to the selected accounts.",
      );
    } catch (err) {
      const code = err?.code;
      if (code === "SOCIAL_409_DRAFT_STATE") {
        const fresh = await socialCommentsApi.getDraft(saved.id).catch(() => null);
        if (fresh) setActiveDraft(fresh);
        loadDrafts();
      } else if (code === "SOCIAL_409_APPROVAL_REQUIRED") {
        toast?.info("Approval required", "Ask the workspace owner to approve this AI draft.");
      } else if (code === "SOCIAL_409_CAPABILITY_UNAVAILABLE") {
        toast?.error("Missing permissions", "An account cannot publish. Reloading accounts.");
        onReloadConnections?.();
      } else if (code === "VALIDATION_422") {
        toast?.error("Validation error", "Check targets, media, or schedule time.");
      } else {
        toast?.error("Publish failed", "Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRetryPublication(pubId) {
    if (!canPublish || retryingPubId) return;
    setRetryingPubId(pubId);
    try {
      await socialCommentsApi.retryPublication(pubId);
      toast?.info("Retrying", "Retrying failed account publication.");
      if (activeDraft?.id) loadPublications(activeDraft.id);
      loadDrafts();
    } catch {
      toast?.error("Retry failed", "Please try again.");
    } finally {
      setRetryingPubId("");
    }
  }

  async function handleDeleteDraft(draftId) {
    if (!canPublish) return;
    try {
      await socialCommentsApi.deleteDraft(draftId);
      if (activeDraft?.id === draftId) resetComposer();
      loadDrafts();
      toast?.success("Draft deleted", "Draft was removed.");
    } catch (err) {
      if (err?.code === "SOCIAL_502_META_API_ERROR") {
        toast?.error(
          "Facebook did not cancel",
          "Facebook did not delete the scheduled post. It will still go out. Please try again.",
        );
      } else {
        toast?.error("Could not delete draft", "Please try again.");
      }
    }
  }

  if (publishingDisabled) return null;

  const isLocked = activeDraft?.status === "publishing" || !canPublish;
  const activeMedia = Array.isArray(activeDraft?.media) ? activeDraft.media : [];
  const parsedTags = parseHashtags(hashtagsRaw);
  const hashtagText = formatHashtagsForPreview(parsedTags);
  const activePreviewCaption =
    previewPlatform === "instagram"
      ? (customizePerPlatform ? captionIg : captionFb) || ""
      : captionFb || "";
  const igCombinedLength =
    ((customizePerPlatform ? captionIg : captionFb) || "").length +
    (hashtagText ? hashtagText.length + 1 : 0);

  const previewAccount =
    publishableAccounts.find(
      (a) => selectedTargets.includes(a.id) && a.platform === previewPlatform,
    ) ||
    publishableAccounts.find((a) => selectedTargets.includes(a.id)) ||
    publishableAccounts[0];

  const firstMedia = activeMedia[0];
  const firstMediaUrl = firstMedia ? previewUrls[firstMedia.id] : "";

  return (
    <div className="spc-root">
      <div className="spc-studio">
        {/* LEFT COMPOSER COLUMN */}
        <div className="spc-left">
          {/* 1. Post to */}
          <section className="spc-card">
            <div className="spc-card-head">
              <h3>Post to</h3>
              {activeDraft?.status && (
                <span className="sc-pill">{activeDraft.status}</span>
              )}
            </div>
            {publishableAccounts.length === 0 ? (
              <p className="spc-subcopy">
                No connected accounts currently have publishing permission. Connect or
                re-authorize a Facebook Page or Instagram account in the Accounts tab.
              </p>
            ) : (
              <div className="spc-targets-list">
                {publishableAccounts.map((acc) => {
                  const selected = selectedTargets.includes(acc.id);
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      disabled={isLocked}
                      className={`spc-target-chip ${selected ? "is-selected" : ""}`}
                      onClick={() =>
                        setSelectedTargets((old) =>
                          old.includes(acc.id)
                            ? old.filter((id) => id !== acc.id)
                            : [...old, acc.id],
                        )
                      }
                    >
                      <span className="spc-target-dot">
                        {acc.picture_url ? (
                          <img src={acc.picture_url} alt="" />
                        ) : (
                          String(acc.name || acc.platform || "A").slice(0, 1).toUpperCase()
                        )}
                      </span>
                      <span>
                        {acc.name || acc.username || acc.external_id} ({acc.platform})
                      </span>
                      {selected && <CheckCircle2 size={14} />}
                    </button>
                  );
                })}
              </div>
            )}
            {hasInstagramTarget && (
              <p className="spc-subcopy">
                Instagram requires a JPEG image (max 10) or MP4/MOV video, and the
                Instagram chat channel of the same account must be connected.
              </p>
            )}
          </section>

          {/* 2. Media */}
          <section className="spc-card">
            <div className="spc-card-head">
              <h3>Media</h3>
              <button
                type="button"
                className="dp-secondary-button"
                disabled={isLocked || uploadingMedia}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={13} />
                {uploadingMedia ? "Uploading…" : "Add photo/video"}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                hidden
                accept={
                  hasInstagramTarget
                    ? "image/jpeg,video/mp4,video/quicktime"
                    : "image/jpeg,image/png,video/mp4,video/quicktime"
                }
                onChange={handleFilesSelected}
              />
            </div>
            <p className="spc-subcopy">
              Share photos and videos. Max 10 MB per image (up to 10; JPEG only for
              Instagram) or 19 MB for one MP4/MOV video.
            </p>
            {mediaError && (
              <p className="sc-health-note is-error" role="alert">
                {mediaError}
              </p>
            )}
            {activeMedia.length > 0 && (
              <div className="spc-media-grid">
                {activeMedia.map((m, idx) => (
                  <div className="spc-media-tile" key={m.id}>
                    <div className="spc-media-thumb">
                      {previewUrls[m.id] ? (
                        m.media_type === "video" ? (
                          <video src={previewUrls[m.id]} muted />
                        ) : (
                          <img src={previewUrls[m.id]} alt={m.filename || ""} />
                        )
                      ) : m.media_type === "video" ? (
                        <Film size={22} />
                      ) : (
                        <ImageIcon size={22} />
                      )}
                    </div>
                    <div className="spc-media-bar">
                      <span title={m.filename}>{m.filename || m.media_type}</span>
                      {!isLocked && (
                        <>
                          {idx > 0 && (
                            <button
                              type="button"
                              className="spc-mini-btn"
                              onClick={() => {
                                const copy = [...activeMedia];
                                [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                                handleUpdateMediaOrder(copy);
                              }}
                              title="Move left"
                            >
                              ‹
                            </button>
                          )}
                          <button
                            type="button"
                            className="spc-mini-btn"
                            onClick={() =>
                              handleUpdateMediaOrder(
                                activeMedia.filter((item) => item.id !== m.id),
                              )
                            }
                            title="Remove"
                          >
                            ×
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 3. Post Details + AI Captions + Approval */}
          <section className="spc-card">
            <div className="spc-card-head">
              <h3>Post details</h3>
              {canPublish && (
                <button
                  type="button"
                  className="dp-secondary-button"
                  disabled={isLocked}
                  onClick={() => setAiOpen((v) => !v)}
                >
                  <Sparkles size={13} />
                  AI caption
                </button>
              )}
            </div>

            <FormField label="Internal title (optional, max 200)">
              <FieldInput
                maxLength={200}
                placeholder="e.g. Summer sale launch"
                value={title}
                disabled={isLocked}
                onChange={(e) => setTitle(e.target.value)}
              />
            </FormField>

            <label className="spc-switch-row">
              <span>Customize post for Facebook and Instagram</span>
              <span className="spc-switch">
                <input
                  type="checkbox"
                  checked={customizePerPlatform}
                  disabled={isLocked}
                  onChange={(e) => setCustomizePerPlatform(e.target.checked)}
                />
              </span>
            </label>

            <FormField
              label={customizePerPlatform ? "Facebook caption" : "Text"}
              hint={`${captionFb.length} / 5000 characters`}
            >
              <FieldTextarea
                rows={4}
                maxLength={5000}
                placeholder="Write your post text…"
                value={captionFb}
                disabled={isLocked}
                onChange={(e) => setCaptionFb(e.target.value)}
              />
            </FormField>

            {customizePerPlatform && (
              <FormField
                label="Instagram caption"
                hint={`${igCombinedLength} / 2200 characters (including hashtags)`}
                error={
                  igCombinedLength > 2200
                    ? "Instagram caption plus hashtags exceeds 2200 characters."
                    : ""
                }
              >
                <FieldTextarea
                  rows={3}
                  maxLength={2200}
                  placeholder="Leave empty to use Facebook caption…"
                  value={captionIg}
                  disabled={isLocked}
                  onChange={(e) => setCaptionIg(e.target.value)}
                />
              </FormField>
            )}

            <FormField
              label="Hashtags (up to 30)"
              hint={`${parsedTags.length} / 30 hashtags · appended below captions`}
            >
              <FieldInput
                placeholder="summer sale bellbee"
                value={hashtagsRaw}
                disabled={isLocked}
                onChange={(e) => setHashtagsRaw(e.target.value)}
              />
            </FormField>

            {aiOpen && canPublish && (
              <div className="spc-ai-box">
                <FormField label="What should this post be about?">
                  <FieldTextarea
                    rows={2}
                    maxLength={1000}
                    placeholder="e.g. 20% off weekend sale on all pastries"
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                  />
                </FormField>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <FormField label="Tone (optional)">
                    <FieldInput
                      maxLength={40}
                      placeholder="Friendly, bold…"
                      value={aiTone}
                      onChange={(e) => setAiTone(e.target.value)}
                    />
                  </FormField>
                  <FormField label="Language (optional)">
                    <FieldInput
                      maxLength={32}
                      placeholder="English, Urdu…"
                      value={aiLanguage}
                      onChange={(e) => setAiLanguage(e.target.value)}
                    />
                  </FormField>
                </div>
                <div>
                  <button
                    type="button"
                    className="dp-primary-button"
                    disabled={aiGenerating}
                    onClick={handleGenerateAiCaptions}
                  >
                    <Sparkles size={13} />
                    {aiGenerating ? "Generating…" : "Generate 3 options"}
                  </button>
                </div>

                {Array.isArray(aiGeneration?.options) && aiGeneration.options.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {aiGeneration.options.map((opt, idx) => (
                      <div className="spc-ai-option" key={idx}>
                        <div className="spc-card-head">
                          <span className="sc-pill">{opt.tone || `Option ${idx + 1}`}</span>
                          <button
                            type="button"
                            className="dp-secondary-button"
                            onClick={() => handleChooseAiOption(idx)}
                          >
                            Use this option
                          </button>
                        </div>
                        <p className="sc-comment-text">{opt.caption_facebook}</p>
                        {Array.isArray(opt.uncertain_facts) &&
                          opt.uncertain_facts.length > 0 && (
                            <div className="spc-uncertain">
                              <strong>Please check:</strong>{" "}
                              {opt.uncertain_facts.join(" · ")}
                            </div>
                          )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeDraft?.ai_generated && !activeDraft?.approval_valid && (
              <div className="sc-health-note is-warning" role="status">
                <strong>Waiting for the owner&apos;s approval.</strong> AI-generated drafts
                must be approved by the workspace owner before publishing.
                {isWorkspaceOwner && (
                  <div style={{ marginTop: 8 }}>
                    <button
                      type="button"
                      className="dp-primary-button"
                      disabled={approving}
                      onClick={handleApproveDraft}
                    >
                      <ShieldCheck size={13} />
                      {approving ? "Approving…" : "Approve AI draft"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 4. Schedule */}
          <section className="spc-card">
            <label className="spc-switch-row">
              <span>
                <CalendarClock size={14} style={{ display: "inline", marginRight: 6 }} />
                Schedule — Set date and time
              </span>
              <span className="spc-switch">
                <input
                  type="checkbox"
                  checked={scheduleEnabled}
                  disabled={isLocked}
                  onChange={(e) => setScheduleEnabled(e.target.checked)}
                />
              </span>
            </label>

            {scheduleEnabled && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <FormField label="Date & time (at least 2 min ahead)">
                  <FieldInput
                    type="datetime-local"
                    value={scheduleLocal}
                    disabled={isLocked}
                    onChange={(e) => setScheduleLocal(e.target.value)}
                  />
                </FormField>
                <FormField label="Timezone">
                  <FieldSelect
                    value={timezone}
                    disabled={isLocked}
                    onChange={(e) => setTimezone(e.target.value)}
                  >
                    {COMMON_TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </FieldSelect>
                </FormField>
              </div>
            )}

            {activeDraft?.status === "scheduled" && canPublish && (
              <div>
                <button
                  type="button"
                  className="dp-secondary-button"
                  disabled={submitting}
                  onClick={handleUnschedule}
                >
                  Unschedule post
                </button>
              </div>
            )}
          </section>

          {/* 5. Sticky Bottom Action Bar */}
          {canPublish && (
            <div className="spc-action-bar">
              <button
                type="button"
                className="dp-secondary-button"
                disabled={saving || submitting}
                onClick={resetComposer}
              >
                Cancel
              </button>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="dp-secondary-button"
                  disabled={isLocked || saving || submitting}
                  onClick={() => ensureDraftSaved()}
                >
                  {saving ? "Saving…" : "Finish later"}
                </button>
                <button
                  type="button"
                  className="dp-primary-button"
                  disabled={
                    isLocked ||
                    saving ||
                    submitting ||
                    (activeDraft?.ai_generated && !activeDraft?.approval_valid)
                  }
                  onClick={handlePublishOrSchedule}
                >
                  <Send size={13} />
                  {submitting
                    ? "Sending…"
                    : scheduleEnabled
                      ? "Schedule"
                      : "Publish"}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT STICKY LIVE PREVIEW COLUMN */}
        <aside className="spc-right" aria-label="Live post preview">
          <div className="spc-preview-toolbar">
            <FieldSelect
              aria-label="Preview platform"
              value={previewPlatform}
              onChange={(e) => setPreviewPlatform(e.target.value)}
            >
              <option value="facebook">Facebook Feed preview</option>
              <option value="instagram">Instagram Feed preview</option>
            </FieldSelect>

            <div className="spc-device-toggle" role="group" aria-label="Preview width">
              <button
                type="button"
                className={previewDevice === "desktop" ? "is-active" : ""}
                onClick={() => setPreviewDevice("desktop")}
                title="Desktop preview"
              >
                <Monitor size={15} />
              </button>
              <button
                type="button"
                className={previewDevice === "mobile" ? "is-active" : ""}
                onClick={() => setPreviewDevice("mobile")}
                title="Mobile preview"
              >
                <Smartphone size={15} />
              </button>
            </div>
          </div>

          <article
            className={`spc-feed-card ${previewDevice === "mobile" ? "is-mobile" : ""}`}
          >
            <header className="spc-feed-head">
              <span className="sc-avatar" style={{ width: 36, height: 36, flex: "0 0 36px" }}>
                {previewAccount?.picture_url ? (
                  <img src={previewAccount.picture_url} alt="" />
                ) : (
                  String(previewAccount?.name || "B").slice(0, 1).toUpperCase()
                )}
              </span>
              <div>
                <strong>{previewAccount?.name || "Your Page"}</strong>
                <span>{scheduleEnabled && scheduleLocal ? `Scheduled · ${timezone}` : "Just now"}</span>
              </div>
            </header>

            {(activePreviewCaption || hashtagText) && (
              <div className="spc-feed-caption">
                {activePreviewCaption}
                {hashtagText && (
                  <div className="spc-feed-hashtags" style={{ marginTop: 4 }}>
                    {hashtagText}
                  </div>
                )}
              </div>
            )}

            <div className="spc-feed-media">
              {firstMediaUrl ? (
                firstMedia.media_type === "video" ? (
                  <video src={firstMediaUrl} controls />
                ) : (
                  <img src={firstMediaUrl} alt="" />
                )
              ) : (
                <div style={{ textAlign: "center", padding: 20 }}>
                  <ImageIcon size={34} />
                  <p style={{ margin: "6px 0 0", fontSize: 11 }}>
                    {activeMedia.length > 0
                      ? `${activeMedia.length} media file(s) attached`
                      : "Media preview appears here"}
                  </p>
                </div>
              )}
            </div>

            <footer className="spc-feed-footer">
              <span>Like</span>
              <span>Comment</span>
              <span>Share</span>
            </footer>
          </article>

          {/* Per-Account Publication Status */}
          {publications.length > 0 && (
            <div className="spc-card" style={{ width: "100%" }}>
              <div className="spc-card-head">
                <h3>Publication status</h3>
                <button
                  type="button"
                  className="dp-secondary-button"
                  onClick={() => activeDraft?.id && loadPublications(activeDraft.id)}
                >
                  <RefreshCw size={12} />
                  Refresh
                </button>
              </div>
              {publications.map((pub) => (
                <div className="spc-pub-row" key={pub.id}>
                  <div style={{ minWidth: 0 }}>
                    <strong>{pub.platform}</strong> ·{" "}
                    <span>
                      {["queued", "publishing", "container_created"].includes(pub.status)
                        ? "Being sent"
                        : pub.status === "published"
                          ? "Published"
                          : pub.status === "failed"
                            ? `Not published${pub.error_message ? `: ${pub.error_message}` : ""}`
                            : pub.status === "unconfirmed"
                              ? pub.error_code === "connection_disconnected"
                                ? "Please delete the post on Facebook."
                                : "Please check the account: the post may be there already."
                              : "Cancelled"}
                    </span>
                  </div>
                  {pub.status === "failed" && canPublish && (
                    <button
                      type="button"
                      className="dp-secondary-button"
                      disabled={retryingPubId === pub.id}
                      onClick={() => handleRetryPublication(pub.id)}
                    >
                      {retryingPubId === pub.id ? "Retrying…" : "Try again"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>

      {/* SAVED DRAFTS & SCHEDULED POSTS */}
      <Panel>
        <div className="dp-panel-heading">
          <h2>Drafts &amp; Scheduled Posts</h2>
          <FieldSelect
            aria-label="Filter drafts by status"
            value={draftsFilter}
            onChange={(e) => setDraftsFilter(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="draft">Draft</option>
            <option value="scheduled">Scheduled</option>
            <option value="publishing">Publishing</option>
            <option value="published">Published</option>
            <option value="partial">Partial</option>
            <option value="failed">Failed</option>
          </FieldSelect>
        </div>

        {loadingDrafts && drafts.length === 0 ? (
          <p role="status">Loading drafts…</p>
        ) : drafts.length === 0 ? (
          <EmptyState
            icon={ImageIcon}
            title="No drafts yet"
            description="Create a post above to save a draft, publish now, or schedule for later."
          />
        ) : (
          <div className="spc-drafts-grid">
            {drafts.map((d) => (
              <article className="spc-draft-card" key={d.id}>
                <div className="spc-card-head">
                  <strong style={{ fontSize: 13 }}>
                    {d.title || "(Untitled draft)"}
                  </strong>
                  <span
                    className={`sc-pill ${
                      d.status === "published"
                        ? "is-healthy"
                        : d.status === "failed" || d.status === "partial"
                          ? "is-error"
                          : "is-warning"
                    }`}
                  >
                    {d.status}
                  </span>
                </div>
                <p className="sc-post-caption">
                  {d.caption_facebook || d.caption_instagram || "(No caption)"}
                </p>
                {d.ai_generated && !d.approval_valid && (
                  <span className="sc-pill is-warning">Waiting for owner approval</span>
                )}
                <div style={{ display: "flex", gap: 8, marginTop: "auto" }}>
                  <button
                    type="button"
                    className="dp-secondary-button"
                    onClick={() => openDraftInEditor(d)}
                  >
                    Open
                  </button>
                  {canPublish && d.status !== "publishing" && (
                    <button
                      type="button"
                      className="dp-secondary-button"
                      onClick={() => handleDeleteDraft(d.id)}
                    >
                      <Trash2 size={12} />
                      Delete
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
