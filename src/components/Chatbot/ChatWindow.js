import ChatMessages from "./ChatMessages";
import MessageInput from "./MessageInput";
export default function ChatWindow({
  customer,
  messages,
  messagesEndRef,
  inputRef,
  isSending,
  apiError,
  onSendMessage,
  handover,
  staffTyping,
  aiTyping,
  onTypingChange,
  onStopTyping,
  onCancel,
  config,
  closed,
}) {
  const available =
    handover?.state === "waiting" ||
    handover?.state === "connected" ||
    config.ai_available === true;
  return (
    <div className="chatbot-conversation">
      <ChatMessages
        messages={messages}
        customer={customer}
        messagesEndRef={messagesEndRef}
        aiTyping={!closed && aiTyping}
        staffTyping={!closed && staffTyping}
      />
      {handover?.state === "waiting" && (
        <p className="chatbot-runtime-status">Waiting for human support…</p>
      )}
      {handover?.state === "connected" && (
        <p className="chatbot-runtime-status">
          Connected with {handover.agent?.first_name || "a team member"}
        </p>
      )}
      {handover?.can_cancel && handover.state !== "none" && (
        <button
          className="chatbot-runtime-action"
          disabled={isSending}
          onClick={onCancel}
        >
          {handover.state === "connected"
            ? "Return to AI"
            : "Cancel human support request"}
        </button>
      )}
      {closed && (
        <p className="chatbot-runtime-status">
          This conversation has closed. Start a new chat.
        </p>
      )}
      {!available && !closed && (
        <p className="chatbot-runtime-status">
          Chat replies are temporarily unavailable.
        </p>
      )}
      {apiError && (
        <div className="chatbot-api-error" role="alert">
          {apiError}
        </div>
      )}
      {messages.length === 0 && (
        <div className="chatbot-quick-replies">
          {(config.widget.quick_replies || []).map((v, i) => (
            <button
              key={i}
              disabled={isSending || !available || closed}
              onClick={() => onSendMessage(v)}
            >
              {v}
            </button>
          ))}
        </div>
      )}
      <MessageInput
        inputRef={inputRef}
        isSending={isSending}
        onSendMessage={onSendMessage}
        disabled={!available || closed}
        onTypingChange={onTypingChange}
        onStopTyping={onStopTyping}
      />
    </div>
  );
}