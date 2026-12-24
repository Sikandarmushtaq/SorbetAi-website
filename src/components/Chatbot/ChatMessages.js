import { CheckCheck } from "lucide-react";
import { DELETED_MESSAGE_TEXT } from "../dashboard/common/messageRevisions";
import { API_ORIGIN } from "../../services/apiConfig";
function safeImage(value) {
  try {
    const url = new URL(value, API_ORIGIN);
    return ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : "";
  } catch {
    return "";
  }
}

export default function ChatMessages({
  messages = [],
  customer,
  messagesEndRef,
  aiTyping,
  staffTyping,
}) {
  return (
    <div className="chatbot-messages">
      {messages.map((message) => {
        const isUser = message.sender === "user";

        return (
          <div
            key={message.id}
            className={`chatbot-message-row ${
              isUser ? "user-row" : "assistant-row"
            }`}
          >
            <div
              className={`chatbot-message ${
                isUser ? "user-message" : "assistant-message"
              }`}
            >
              <span className="chatbot-message-sender">
                {isUser
                  ? customer?.name || "You"
                  : message.sender === "agent"
                    ? "Support team"
                    : "Bellbee AI"}
              </span>

              {message.deletedAt ? <p className="chatbot-revision-deleted">{DELETED_MESSAGE_TEXT}</p> : message.text && <p>{message.text}</p>}
              {message.editedAt && !message.deletedAt && <small className="chatbot-revision-label">{message.createdAt && <time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"})}</time>} · edited</small>}
              {!message.deletedAt && (message.images || []).map((image, i) => {
                const url = safeImage(image.url);
                return url ? (
                  <a
                    key={i}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <img
                      src={url}
                      alt="Shared attachment"
                      loading="lazy"
                      style={{ maxWidth: "100%", borderRadius: 8 }}
                    />
                  </a>
                ) : null;
              })}

              {!message.deletedAt && message.fileName && (
                <small className="chatbot-attachment-name">
                  Attachment: {message.fileName}
                </small>
              )}

              {isUser && (
                <small className="chatbot-message-status">
                  {message.pending ? (
                    "Sending…"
                  ) : (
                    <>
                      <CheckCheck size={12} /> Sent
                    </>
                  )}
                </small>
              )}
            </div>
          </div>
        );
      })}

      {(aiTyping || staffTyping) && (
        <div className="chatbot-message-row assistant-row">
          <div className="chatbot-typing" role="status" aria-label={staffTyping ? "Team is typing" : "Assistant is typing"}>
            <span />
            <span />
            <span />
          </div>
          {staffTyping && <small className="chatbot-runtime-status">Team is typing…</small>}
        </div>
      )}

      <div ref={messagesEndRef} />
    </div>
  );
}