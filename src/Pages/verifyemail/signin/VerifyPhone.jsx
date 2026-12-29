import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, MessageCircle, RefreshCw, ShieldCheck } from 'lucide-react';

import './VerifyEmail.css';
import { useAuth } from '../../../context/AuthContext';
import { useOptionalDashboardToast } from '../../../components/dashboard/common/DashboardToastProvider';
import { PhoneVerificationFlow } from '../../../components/dashboard/common/PhoneVerificationModal';

// Full-screen blocking owner phone verification page (uses existing VerifyEmail.css theme)
export default function VerifyPhone() {
  const { user, syncUser, signOut } = useAuth();
  const toast = useOptionalDashboardToast();
  const location = useLocation();
  const navigate = useNavigate();
  const [checking, setChecking] = useState(false);

  const destination = (() => {
    const from = location.state?.from;
    return /^\/dashboard(?:\/|$)/.test(from?.pathname || '') ? from : '/dashboard';
  })();

  const handleVerified = async () => {
    const fresh = await syncUser();
    toast?.success('Phone number verified', 'You can now access your workspace.');
    if (!fresh?.phone_verification_required) {
      navigate(destination, { replace: true });
    }
  };

  const handleCheckStatus = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const fresh = await syncUser();
      if (fresh?.phone_verified === true && !fresh?.phone_verification_required) {
        toast?.success('Phone number verified', 'Redirecting to your dashboard.');
        navigate(destination, { replace: true });
      } else {
        toast?.info('Verification still pending', 'Complete WhatsApp verification or wait for team approval.');
      }
    } catch (e) {
      toast?.error('Unable to check status', e.message);
    } finally {
      setChecking(false);
    }
  };

  return (
    <main className="verify-email-page">
      <div className="verify-email-blob verify-blob-one" aria-hidden="true" />
      <div className="verify-email-blob verify-blob-two" aria-hidden="true" />

      <section className="verify-email-card" style={{ maxWidth: 540 }}>
        <Link to="/" className="verify-email-brand">
          <span className="verify-brand-icon" aria-hidden="true">
            <MessageCircle size={19} color="#fffaf0" />
          </span>
          Bellbee
        </Link>

        <div className="verify-email-icon" aria-hidden="true">
          <ShieldCheck size={34} color="#10372a" />
        </div>

        <p className="verify-email-eyebrow">OWNER VERIFICATION REQUIRED</p>
        <h1 style={{ fontSize: 'clamp(28px, 5vw, 36px)' }}>Verify your phone</h1>
        <p style={{ marginTop: 10, opacity: 0.8, lineHeight: 1.5 }}>
          Confirm your personal WhatsApp number before accessing workspace features.
        </p>

        {/* Three separate account status indicators per handover spec */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: 8,
            margin: '18px 0',
          }}
        >
          <div style={{ padding: 10, borderRadius: 12, background: '#f3ede1' }}>
            <small style={{ display: 'block', opacity: 0.7 }}>Email</small>
            <strong>{user?.is_verified ? 'Verified' : 'Unverified'}</strong>
          </div>
          <div style={{ padding: 10, borderRadius: 12, background: '#f3ede1', overflowWrap: 'anywhere' }}>
            <small style={{ display: 'block', opacity: 0.7 }}>Phone on file</small>
            <strong>{user?.phone || 'Not set'}</strong>
          </div>
          <div style={{ padding: 10, borderRadius: 12, background: '#f3ede1' }}>
            <small style={{ display: 'block', opacity: 0.7 }}>Phone verified</small>
            <strong>{user?.phone_verified ? 'Verified' : 'Not verified'}</strong>
          </div>
        </div>

        <PhoneVerificationFlow
          savedPhone={user?.phone || ''}
          onVerified={handleVerified}
        />

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            marginTop: 20,
            paddingTop: 14,
            borderTop: '1px solid rgba(16, 55, 42, 0.1)',
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            className="dp-secondary-button"
            disabled={checking}
            onClick={handleCheckStatus}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <RefreshCw size={15} />
            {checking ? 'Checking…' : 'Check status'}
          </button>

          <button
            type="button"
            className="dp-secondary-button"
            onClick={() => signOut()}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <LogOut size={15} />
            Sign out
          </button>
        </div>
      </section>
    </main>
  );
}
