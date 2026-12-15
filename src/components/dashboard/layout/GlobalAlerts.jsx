import {
  channelsApi,
  getWhatsAppChannel,
  isWhatsAppConnected,
} from "../../../services/dashboard/channels.api.js";
import "./GlobalAlerts.css";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, MessageSquare, Sparkles, X } from "lucide-react";
import { useFreePlan } from "../common/FreePlanContext";
// Displays only account alerts confirmed by the connected workspace APIs.
export default function GlobalAlerts() {
  const [whatsappVisible, setWhatsappVisible] = useState(false);
  const [whatsappKnown, setWhatsappKnown] = useState(false);
  const [planVisible, setPlanVisible] = useState(true);
  const navigate = useNavigate();
  const { isStarted, isStatusKnown, openFreePlan } = useFreePlan();

  useEffect(() => {
    let active = true;
    if (!channelsApi.isConfigured()) return undefined;
    let generation = 0;
    const refresh = () => {
      const current = ++generation;
      channelsApi
        .summary()
        .then((response) => {
          if (!active || current !== generation) return;
          const whatsapp = getWhatsAppChannel(response);
          const known = Boolean(whatsapp && whatsapp.endpoint_limit > 0);
          setWhatsappKnown(known);
          setWhatsappVisible(known && !isWhatsAppConnected(whatsapp));
        })
        .catch(() => {
          if (active && current === generation) setWhatsappKnown(false);
        });
    };
    refresh();
    window.addEventListener("bellbee:channels-changed", refresh);
    return () => {
      active = false;
      window.removeEventListener("bellbee:channels-changed", refresh);
    };
  }, []);

  const showWhatsappAlert = whatsappKnown && whatsappVisible;
  const showPlanAlert = isStatusKnown && !isStarted && planVisible;
  if (!showWhatsappAlert && !showPlanAlert) return null;

  return (
    <section className="db-global-alerts" aria-label="Account alerts">
      {showWhatsappAlert && (
        <div className="db-alert db-whatsapp-alert">
          <span className="db-alert-icon">
            <MessageSquare size={18} />
          </span>
          <div className="db-alert-content">
            <strong>WhatsApp is not connected</strong>
            <span>
              Check your WhatsApp connection to receive customer messages.
            </span>
          </div>
          <button
            type="button"
            className="db-alert-action"
            onClick={() => navigate("/dashboard/whatsapp")}
          >
            Reconnect <ArrowRight size={14} />
          </button>
          <button
            type="button"
            className="db-alert-close"
            onClick={() => setWhatsappVisible(false)}
            aria-label="Dismiss WhatsApp alert"
          >
            <X size={15} />
          </button>
        </div>
      )}
      {showPlanAlert && (
        <div className="db-alert db-plan-alert">
          <span className="db-alert-icon">
            <Sparkles size={18} />
          </span>
          <div className="db-alert-content">
            <strong>Your AI is off until you start your free plan.</strong>
            <span>Free, no card needed.</span>
          </div>
          <button
            type="button"
            className="db-alert-action"
            onClick={() => openFreePlan()}
          >
            Start free plan <ArrowRight size={14} />
          </button>
          <button
            type="button"
            className="db-alert-close"
            onClick={() => setPlanVisible(false)}
            aria-label="Dismiss free plan alert"
          >
            <X size={15} />
          </button>
        </div>
      )}
    </section>
  );
}
