
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import {
  ArrowRight,
  CirclePlus,
  Globe,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

import {
  channelsApi, getWhatsAppChannel, isWhatsAppConnected,
} from "../../../services/dashboard/channels.api.js";

import {
  PageHeader,
  Panel,
} from "../../../components/dashboard/common/DashboardUI";

import {
  useDashboardToast,
} from "../../../components/dashboard/common/DashboardToastProvider";

import "./ChannelsPage.css";
import { resolveSocialWorkspace, socialChannel, socialConnected } from "../../../services/dashboard/meta-onboarding.api";
import { websiteChatApi } from "../../../services/dashboard/website-chat.api";

function WhatsAppMark() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="25"
      height="25"
      role="img"
      aria-label="WhatsApp"
    >
      <path
        fill="#25D366"
        d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5.1-1.3A10 10 0 1 0 12 2Z"
      />

      <path
        fill="#fff"
        d="M17.1 14.1c-.28-.14-1.63-.8-1.89-.89-.25-.09-.44-.14-.63.14-.19.28-.72.89-.88 1.07-.16.19-.32.21-.6.07-.28-.14-1.18-.44-2.25-1.4-.83-.74-1.39-1.65-1.55-1.93-.16-.28-.02-.43.12-.57.12-.12.28-.32.42-.48.14-.16.19-.28.28-.47.09-.19.05-.35-.02-.49-.07-.14-.63-1.52-.86-2.08-.23-.54-.46-.47-.63-.48h-.54c-.19 0-.49.07-.75.35-.26.28-.98.96-.98 2.34s1 2.72 1.14 2.91c.14.19 1.97 3.01 4.77 4.22.67.29 1.19.46 1.6.59.67.21 1.19.46 1.6.59.67.21 1.28.18 1.76.11.54-.08 1.63-.67 1.86-1.32.23-.65.23-1.21.16-1.32-.07-.12-.25-.19-.54-.33Z"
      />
    </svg>
  );
}

function MessengerMark() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="25"
      height="25"
      role="img"
      aria-label="Facebook Messenger"
    >
      <path
        fill="#1877F2"
        d="M12 2C6.48 2 2 6.15 2 11.27c0 2.91 1.44 5.5 3.7 7.19V22l3.38-1.85c.93.26 1.91.39 2.92.39 5.52 0 10-4.15 10-9.27S17.52 2 12 2Z"
      />

      <path
        fill="#fff"
        d="m5.5 14.5 5.25-5.6 3.1 3.1 4.65-3.1-5.25 5.6-3.1-3.1-4.65 3.1Z"
      />
    </svg>
  );
}

function InstagramMark() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="25"
      height="25"
      role="img"
      aria-label="Instagram"
    >
      <rect
        x="2.5"
        y="2.5"
        width="19"
        height="19"
        rx="5.5"
        fill="none"
        stroke="#E1306C"
        strokeWidth="2.1"
      />

      <circle
        cx="12"
        cy="12"
        r="4.2"
        fill="none"
        stroke="#E1306C"
        strokeWidth="2.1"
      />

      <circle
        cx="18"
        cy="6.3"
        r="1.35"
        fill="#E1306C"
      />
    </svg>
  );
}

function BrandIcon({ type }) {
  if (type === "whatsapp") {
    return (
      <span className="dp-channels-icon dp-channels-icon-whatsapp">
        <WhatsAppMark />
      </span>
    );
  }

  if (type === "website") {
    return (
      <span className="dp-channels-icon dp-channels-icon-website">
        <Globe size={23} />
      </span>
    );
  }

  if (type === "messenger") return <span className="dp-channels-icon dp-channels-icon-messenger"><MessengerMark /></span>;
  if (type === "instagram") return <span className="dp-channels-icon dp-channels-icon-instagram"><InstagramMark /></span>;
  return (
    <div className="dp-channels-social-icons">
      <span className="dp-channels-icon dp-channels-icon-messenger">
        <MessengerMark />
      </span>

      <span className="dp-channels-icon dp-channels-icon-instagram">
        <InstagramMark />
      </span>
    </div>
  );
}

export default function ChannelsPage() {
  const navigate = useNavigate();

  const toast = useDashboardToast();

  const [websiteStatus, setWebsiteStatus] = useState("Checking status…");
  const [websiteLoading, setWebsiteLoading] = useState(true);

  const [channels, setChannels] =
    useState([]);

  const [loading, setLoading] =
    useState(channelsApi.isConfigured());

  const [error, setError] =
    useState("");

  const [loaded, setLoaded] =
    useState(false);

  const fetchChannels = useCallback(
    async ({
      notify = false,
      isActive = () => true,
    } = {}) => {
      setWebsiteLoading(true);
      setWebsiteStatus("Checking status…");
      const websiteTask = websiteChatApi.list().then(result => {
        if (!isActive()) return;
        const items = result.items || [];
        setWebsiteStatus(items.some(w => w.enabled && ["detected", "verified"].includes(w.install?.state)) ? "Connected" : items.some(w => w.enabled) ? "Awaiting installation" : items.length ? "Disabled" : "Not configured");
      }).catch(() => { if (isActive()) setWebsiteStatus("Status unavailable"); }).finally(() => { if (isActive()) setWebsiteLoading(false); });
      if (!channelsApi.isConfigured()) {
        if (!isActive()) return;

        setLoading(false);
        setLoaded(false);

        setError(
          "Other channel status APIs are not configured."
        );

        if (notify) {
          toast.warning(
            "Channel status unavailable",
            "WhatsApp and social channel status endpoint is not configured."
          );
        }

        await websiteTask;
        return;
      }

      setLoading(true);
      setError("");

      try {
        const response =
          await channelsApi.summary(undefined, await resolveSocialWorkspace());

        if (!isActive()) return;

        setChannels(
          response?.channels || []
        );

        setLoaded(true);

        if (notify) {
          toast.success(
            "Channel statuses refreshed",
            "Latest available channel data was loaded."
          );
        }
      } catch (failure) {
        if (!isActive()) return;

        const message =
          failure?.message ||
          "Unable to load channel statuses.";

        setError(message);
        setLoaded(false);

        if (notify) {
          toast.error(
            "Channel refresh failed",
            message
          );
        }
      } finally {
        await websiteTask;
        if (isActive()) {
          setLoading(false);
        }
      }
    },
    [toast]
  );

  useEffect(() => {
    let active = true;

    fetchChannels({
      isActive: () => active,
    });

    return () => {
      active = false;
    };
  }, [fetchChannels]);

  const whatsapp = getWhatsAppChannel({ channels });
  function statusForWhatsApp() {
    if (loading) return "Checking status…";
    if (error || !loaded || !whatsapp) return "Status unavailable";
    if (isWhatsAppConnected(whatsapp)) return "Connected";
    if (whatsapp.endpoint_limit === 0) return "Not entitled";
    const connection = whatsapp.connections?.find(item => item.status !== "disconnected");
    return connection ? connection.status.replaceAll("_", " ") : "Not connected";
  }

  function statusForSocial(type) {
    if (loading) return "Checking status…";
    const item = socialChannel({ channels }, type);
    if (error || !loaded || !item) return "Status unavailable";
    if (socialConnected(item)) return "Connected";
    if (item.endpoint_limit === 0) return "Not entitled";
    const connection = item.connections?.find(conn => conn.status !== "disconnected");
    return connection ? connection.status.replaceAll("_", " ") : "Not connected";
  }
  const cards = [
    {
      key: "whatsapp",
      title: "WhatsApp",
      description:
        "Your AI assistant replies to customers automatically on WhatsApp.",
      status: statusForWhatsApp(),
      detail: whatsapp && !error && loaded ? `${whatsapp.allocated} / ${whatsapp.endpoint_limit} numbers allocated · ${whatsapp.reserved} reserved` : "",
      route: "/dashboard/whatsapp",
      button: "Manage Channel",
    },
    {
      key: "website",
      title: "Website Chat",
      description:
        "Embed your AI assistant on your website to answer business information and support questions.",
      status: websiteStatus,
      route: "/dashboard/website-chat",
      button: "Manage Widget",
    },
    {
      key: "messenger",
      title: "Messenger",
      description: "Connect a Facebook Page to receive incoming Messenger messages in your unified inbox.",
      status: statusForSocial("messenger"),
      route: "/dashboard/facebook-instagram#messenger",
      button: "Manage Messenger",
    },
    {
      key: "instagram",
      title: "Instagram",
      description: "Connect a professional account to receive incoming Instagram messages in your unified inbox.",
      status: statusForSocial("instagram"),
      route: "/dashboard/facebook-instagram#instagram",
      button: "Manage Instagram",
    },
  ];

  function openChannel(card) {
    // Navigation is not a successful connection.
    toast.info(
      `Opening ${card.title}`,
      "Manage connection settings on the next page."
    );

    navigate(card.route);
  }

  return (
    <main className="dp-channels-page bb-channels-premium">
      <PageHeader
        title="Your channels"
        description="Monitor your customer messaging channels and manage their settings."
        actions={
          <button
            type="button"
            className="dp-secondary-button bb-channel-refresh"
            disabled={loading || websiteLoading}
            onClick={() =>
              fetchChannels({
                notify: true,
              })
            }
          >
            <RefreshCw
              className={
                (loading || websiteLoading)
                  ? "bb-channel-spinning"
                  : ""
              }
              size={16}
            />

            {(loading || websiteLoading)
              ? "Checking…"
              : "Refresh status"}
          </button>
        }
      />

      {error && (
        <div
          className="dp-inline-notice dp-api-error bb-channel-error"
          role="alert"
        >
          {error}
        </div>
      )}

      <div className="bb-channels-section-title">
        <div>
          <span>
            YOUR MESSAGING CHANNELS
          </span>

          <h2>
            Meet customers wherever they message
          </h2>
        </div>

        <ShieldCheck
          size={21}
          aria-hidden="true"
        />
      </div>

      <div className="dp-channels-cards">
        {cards.map((card) => (
          <Panel
            className={`dp-channels-card bb-channel-${card.key}`}
            key={card.key}
          >
            <div className="dp-channels-card-top">
              <BrandIcon
                type={card.key}
              />

              <span
                className={`dp-channels-status ${
                  card.status ===
                  "Connected"
                    ? "dp-channels-status-connected"
                    : ""
                }`}
              >
                {card.status}
              </span>
            </div>

            <div className="dp-channels-card-body">
              <h2>{card.title}</h2>

              <p>{card.description}</p>
              {card.detail && <p>{card.detail}</p>}
            </div>

            <button
              type="button"
              className="dp-primary-button dp-channels-manage-button"
              onClick={() =>
                openChannel(card)
              }
            >
              <span>{card.button}</span>

              <ArrowRight size={16} />
            </button>
          </Panel>
        ))}
      </div>

      <button
        type="button"
        className="dp-channels-request"
        onClick={() =>
          navigate("/dashboard/support")
        }
      >
        <CirclePlus size={21} />

        <span>
          Need another channel? Contact support
        </span>

        <ArrowRight size={16} />
      </button>
    </main>
  );
}