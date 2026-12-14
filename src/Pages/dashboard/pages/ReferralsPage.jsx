
import './ReferralsPage.css';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  Check,
  Copy,

  Info,
  Link2,
  MessageCircle,
  Clock,
  QrCode,
  RefreshCw,
  Ticket,
  Users,
  Sparkles,
} from 'lucide-react';

import { QRCodeSVG } from 'qrcode.react';

import { useAuth } from '../../../context/AuthContext';
import { getCurrentWorkspace } from '../../../services/apiClient';
import { ReferralSignupTable, parseReferralSignups, useReferralData } from '../../../components/dashboard/common/ReferralSignupTable';
import { referralsApi } from '../../../services/dashboard/referrals.api.js';

import {
  Modal,
  useNotice,
} from '../../../components/dashboard/common/DashboardUI';

function firstValue(...values) {
  return values.find(
    (value) =>
      value !== null &&
      value !== undefined &&
      value !== ''
  );
}

function readableNumber(value) {
  if (value === null || value === undefined || value === '') {
    return '—';
  }

  const number = Number(value);

  return Number.isFinite(number)
    ? number.toLocaleString('en-GB')
    : '—';
}

function getReferralData(response) {
  return (
    response?.referral ||
    response?.data?.referral ||
    response?.data ||
    response ||
    {}
  );
}

function StatCard({ icon: Icon, title, value, accent }) {
  return (
    <article className="rf-stat-card">
      <span className={`rf-stat-icon ${accent}`}>
        <Icon size={19} strokeWidth={1.9} />
      </span>

      <span className="rf-stat-title">
        {title}
      </span>

      <strong>{value}</strong>
    </article>
  );
}

export default function ReferralsPage() {
  const { user } = useAuth();
  return <ReferralWorkspaceGate key={user?.id || 'anonymous'} />;
}

function ReferralWorkspaceGate() {
  const [revision, setRevision] = useState(0);
  const loadWorkspace = useCallback(() => getCurrentWorkspace(), []);
  const { data, loading, error } = useReferralData(loadWorkspace, revision);
  const role = String(data?.my_role ?? data?.workspace?.my_role ?? '').toLowerCase();
  const workspaceId = data?.workspace?.id ?? data?.id ?? data?.workspace_id;
  if (loading || error || role !== 'owner' || !workspaceId) return <div className="rf-page"><header className="rf-page-header"><h1>Referrals</h1></header><section className="rf-card" role={error ? 'alert' : 'status'}>{loading ? 'Checking workspace access…' : error ? <><p>{error}</p><button type="button" className="rf-add-button" onClick={() => setRevision(n => n + 1)}>Retry</button></> : role === 'owner' ? 'Workspace ID was not returned. Please reload the dashboard.' : 'Only the workspace owner can manage referrals.'}</section></div>;
  return <OwnerReferrals key={workspaceId} workspaceId={workspaceId} />;
}

function OwnerReferrals({ workspaceId }) {
  const { showNotice, Notice } = useNotice();

  const linkInputRef = useRef(null);

  const [referral, setReferral] = useState(null);
  const [friendCode, setFriendCode] = useState('');

  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(false);
  const [copying, setCopying] = useState(false);

  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [error, setError] = useState('');
  const [applyError, setApplyError] = useState('');

  const configured = referralsApi.isConfigured();
  const [signupRevision, setSignupRevision] = useState(0);
  const loadSignups = useCallback(async signal => parseReferralSignups(await referralsApi.signups(workspaceId, signal)), [workspaceId]);
  const signupList = useReferralData(loadSignups, signupRevision);
  const refreshSignups = () => setSignupRevision(n => n + 1);

  const loadReferrals = useCallback(async () => {
    setLoading(true);
    setError('');

    if (!configured) {
      setReferral(null);
      setError(
        'Referrals API is not configured. Add its backend endpoint to your environment settings.'
      );
      setLoading(false);
      return;
    }

    try {
      const response = await referralsApi.overview(workspaceId);

      setReferral(getReferralData(response));
    } catch (requestError) {
      setReferral(null);
      setError(
        requestError?.message ||
        'Unable to load your referral information.'
      );
    } finally {
      setLoading(false);
    }
  }, [configured, workspaceId]);

  useEffect(() => {
    loadReferrals();
  }, [loadReferrals]);

  // The API returns two distinct fields. Never substitute a URL for a code.
  const rawCode = typeof referral?.referral_code === 'string' ? referral.referral_code.trim() : '';
  const referralCode = /^(?:BBR[A-Z0-9]{9}|BB-R-[A-Z0-9]{6})$/i.test(rawCode) ? rawCode : '';
  const referralLink = typeof referral?.referral_link === 'string' ? referral.referral_link.trim() : '';

  const validLink = (() => {
    try {
      const parsed = new URL(referralLink);

      const isLoopback = (host) => ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'].includes(host);
      return ['https:', 'http:'].includes(parsed.protocol) &&
        !parsed.username && !parsed.password &&
        (!isLoopback(parsed.hostname) || isLoopback(window.location.hostname)) &&
        Boolean(referralCode) && parsed.pathname === '/signup' &&
        parsed.searchParams.get('ref') === referralCode;
    } catch {
      return false;
    }
  })();

  const canApply = referral?.can_apply_code === true;
  const appliedCode = referral?.applied_referral_code;
  const rewardsEnabled = referral?.rewards_enabled === true;
  const deadline = referral?.apply_deadline ? new Date(referral.apply_deadline) : null;
  const deadlineLabel = deadline && Number.isFinite(deadline.getTime()) ? deadline.toLocaleString() : '';
  const applyDescription = appliedCode
    ? `Referral code applied: ${appliedCode}`
    : canApply
      ? (deadlineLabel ? `Apply your friend's code by ${deadlineLabel}.` : 'Apply your friend’s code while eligible.')
      : (referral ? 'You are no longer eligible to apply a referral code.' : 'Eligibility will appear after your referral details load.');

  const stats =
    referral?.stats ||
    referral?.statistics ||
    referral?.summary ||
    {};

  const invited = firstValue(
    stats.businesses_invited,
    stats.businesses_brought,
    stats.invited_count,
    stats.total_referrals,
    referral?.businesses_invited,
    referral?.invited_count
  );

  const subscribed = firstValue(
    stats.subscribed_count,
    stats.subscribed,
    stats.total_subscribed,
    referral?.subscribed_count,
    referral?.subscribed
  );

  const pending = stats.signups_pending;

  const inviteBenefit =
    referral?.invitee_benefit ||
    referral?.invitee_discount_text ||
    referral?.reward_description ||
    'Share Bellbee with other businesses.';

  const infoMessage = referral?.banner_message ||
    (referral && !rewardsEnabled ? 'Referral rewards are coming soon.' :
      'Share your referral link with other businesses.');

  const copyReferral = async () => {
    const value = validLink ? referralLink : '';

    if (!value || copying) return;

    setCopying(true);

    try {
      await navigator.clipboard.writeText(value);

      setCopied(true);

      showNotice('Referral link copied.');

      window.setTimeout(() => {
        setCopied(false);
      }, 2500);
    } catch {
      linkInputRef.current?.focus();
      linkInputRef.current?.select();

      showNotice(
        'Automatic copying is unavailable. Please select and copy the link manually.'
      );
    } finally {
      setCopying(false);
    }
  };

  const copyCode = async () => {
    if (!referralCode) return;
    try { await navigator.clipboard.writeText(referralCode); showNotice('Referral code copied.'); }
    catch { showNotice('Please select and copy the referral code manually.'); }
  };

  const shareOnWhatsApp = () => {
    if (!validLink) {
      showNotice(
        'Your referral link is not available yet.'
      );
      return;
    }

    const message =
      `Join me on Bellbee AI!\n\n` +
      `Use my referral link to sign up:\n` +
      referralLink;

    const shareUrl =
      `https://wa.me/?text=${encodeURIComponent(message)}`;

    window.open(
      shareUrl,
      '_blank',
      'noopener,noreferrer'
    );
  };

  const applyFriendCode = async (event) => {
    event.preventDefault();

    const code = friendCode.trim().toUpperCase();

    if (!code || applying || loading || !canApply) return;
    setApplyError('');
    if (code === referralCode.toUpperCase()) {
      setApplyError('You cannot apply your own referral code.');
      return;
    }

    if (!configured) {
      showNotice(
        'Referrals API is not configured yet.'
      );
      return;
    }

    setApplying(true);

    try {
      const result = await referralsApi.apply(workspaceId, code);

      const applied = getReferralData(result);
      setReferral((previous) => ({ ...previous, ...applied, can_apply_code: false }));
      setFriendCode('');
      showNotice('Referral code applied successfully.');

      await loadReferrals();
      refreshSignups();
    } catch (requestError) {
      const fieldMessage = Array.isArray(requestError?.errors)
        ? requestError.errors.find((item) => item.field === 'referral_code')?.message
        : '';
      setApplyError(fieldMessage || requestError?.message || 'Unable to apply this referral code.');
      if (!['REFERRAL_409_SELF', 'REFERRAL_422_INVALID_CODE'].includes(requestError?.code)) {
        await loadReferrals();
      }
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="rf-page">
      {/* PAGE TITLE */}
      <header className="rf-page-header">
        <h1>Referrals</h1>

        <p>
          Share your link with other businesses.
        </p>
        <button type="button" className="rf-refresh-button" disabled={loading || signupList.loading} onClick={() => { loadReferrals(); refreshSignups(); }}><RefreshCw size={15} /> Refresh</button>
      </header>

      {Notice}

      {/* API ERROR */}
      {error && (
        <div
          className="rf-error"
          role="status"
        >
          <span>{error}</span>

          {configured && (
            <button
              type="button"
              onClick={loadReferrals}
              disabled={loading}
            >
              <RefreshCw size={14} />
              Retry
            </button>
          )}
        </div>
      )}

      {/* REFERRAL INFORMATION BANNER */}
      <section
        className="rf-info-banner"
        role="note"
      >
        <Info size={18} strokeWidth={2} />

        <span>
          {infoMessage}
        </span>
      </section>

      {rawCode && !referralCode && (
        <div className="rf-error" role="status">
          The server returned an invalid referral code. Please contact support.
        </div>
      )}
      {referralLink && !validLink && (
        <div className="rf-error" role="status">
          The referral link is not valid for this website. Please contact support.
        </div>
      )}

      {/* INVITE / FRIEND CODE */}
      <div className="rf-main-grid">
        {/* LEFT CARD */}
        <section className="rf-card rf-invite-card">
          <div className="rf-card-heading">
            <span className="rf-feature-icon">
              <Link2 size={19} />
            </span>

            <div>
              <h2>Invite friends</h2>

              <p>{inviteBenefit}</p>
            </div>
          </div>

          <button
            type="button"
            className="rf-whatsapp-button"
            onClick={shareOnWhatsApp}
            disabled={!validLink || loading}
          >
            <MessageCircle size={17} />
            Share on WhatsApp
          </button>

          <div className="rf-referral-link-row">
            <input
              ref={linkInputRef}
              type="text"
              value={
                loading
                  ? 'Loading your referral link…'
                  : validLink ? referralLink : 'Referral link not available'
              }
              readOnly
              aria-label="Your referral link"
            />

            <button
              type="button"
              className="rf-copy-button"
              onClick={copyReferral}
              disabled={
                loading ||
                !validLink
              }
            >
              {copied ? (
                <Check size={16} />
              ) : (
                <Copy size={16} />
              )}

              {copied ? 'Copied' : 'Copy link'}
            </button>

            <button
              type="button"
              className="rf-qr-button"
              title="Show referral QR code"
              aria-label="Show referral QR code"
              onClick={() => setQrOpen(true)}
              disabled={!validLink || loading}
            >
              <QrCode size={18} />
            </button>
          </div>

          <div className="rf-your-code">
            <span>Your code:</span>

            <strong>
              {loading
                ? '…'
                : referralCode || 'Not available'}
            </strong>
            <button type="button" className="rf-copy-button" disabled={loading || !referralCode} onClick={copyCode}><Copy size={14} /> Copy code</button>
          </div>
        </section>

        {/* RIGHT CARD */}
        <section className="rf-card rf-friend-card">
          <div className="rf-card-heading">
            <span className="rf-feature-icon neutral">
              <Ticket size={18} />
            </span>

            <div>
              <h2>Did a friend invite you?</h2>

              <p>
                {applyDescription}
              </p>
            </div>
          </div>

          <form
            className="rf-friend-form"
            onSubmit={applyFriendCode}
          >
            <input
              type="text"
              value={friendCode}
              maxLength={60}
              placeholder="FRIEND'S CODE"
              aria-label="Friend's referral code"
              onChange={(event) =>
                setFriendCode(
                  event.target.value.toUpperCase()
                )
              }
              disabled={applying || loading || !canApply}
              aria-invalid={Boolean(applyError)}
              required
            />

            <button
              type="submit"
              className="rf-add-button"
              disabled={
                applying ||
                loading ||
                !friendCode.trim() ||
                !configured ||
                !canApply
              }
            >
              {applying ? 'Adding…' : 'Add'}
            </button>
          </form>
          {applyError && <p className="rf-error" role="alert">{applyError}</p>}
        </section>
      </div>

      {/* STATISTICS */}
      <section
        className="rf-stats"
        aria-label="Referral statistics"
      >
        <StatCard
          icon={Users}
          title="BUSINESSES YOU BROUGHT"
          value={
            loading
              ? '—'
              : readableNumber(invited)
          }
          accent="people"
        />

        <StatCard
          icon={Clock}
          title="PENDING SIGNUPS"
          value={
            loading
              ? '—'
              : readableNumber(pending)
          }
          accent="subscribed"
        />

        <StatCard
          icon={Sparkles}
          title="SUBSCRIBED"
          value={
            loading
              ? '—'
              : readableNumber(subscribed)
          }
          accent="savings"
        />
      </section>

      <section className="rf-card rf-signups-card">
        <div className="rft-heading"><div><h2>Businesses you invited</h2><p>Track signup and registration status for businesses using your code.</p></div><button type="button" className="rf-refresh-button" disabled={signupList.loading} onClick={refreshSignups}><RefreshCw size={14} /> Refresh</button></div>
        {signupList.loading ? <p className="rft-feedback" role="status">Loading referred businesses…</p> : signupList.error ? <p className="rft-feedback" role="alert">{signupList.error}</p> : signupList.data?.rows.length ? <ReferralSignupTable rows={signupList.data.rows} /> : <p className="rft-feedback">No referred businesses yet.</p>}
        {signupList.data?.total != null && signupList.data.total > signupList.data.rows.length && <p className="rft-feedback">Showing {signupList.data.rows.length} of {signupList.data.total} records returned. Additional owner pagination is not documented.</p>}
      </section>

      {/* QR CODE POPUP */}
      {qrOpen && validLink && (
        <Modal
          title="Your referral QR code"
          description="Let someone scan this code to open your referral link."
          onClose={() => setQrOpen(false)}
          footer={
            <>
              <button
                type="button"
                className="rf-modal-secondary"
                onClick={() => setQrOpen(false)}
              >
                Close
              </button>

              <button
                type="button"
                className="rf-modal-primary"
                onClick={copyReferral}
              >
                <Copy size={15} />
                Copy link
              </button>
            </>
          }
        >
          <div className="rf-qr-modal-content">
            <div className="rf-qr-image">
              <QRCodeSVG
                value={referralLink}
                size={208}
                level="M"
                bgColor="#FFFFFF"
                fgColor="#10372A"
                marginSize={2}
              />
            </div>

            {referralCode && (
              <p className="rf-qr-code-text">
                Referral code:
                <strong>{referralCode}</strong>
              </p>
            )}

            <p className="rf-qr-url">
              {referralLink}
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}