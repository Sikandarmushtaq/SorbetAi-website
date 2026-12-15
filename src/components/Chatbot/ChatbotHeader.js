export default function ChatbotHeader({ screen, onEndChat, replyTime }) {
  return (
    <div className="chatbot-header">
      <div className="chatbot-header-copy">
        <span className="chatbot-header-title">Chat with us</span>
        {replyTime && (
          <small className="chatbot-header-reply">
            Expected reply: {replyTime}
          </small>
        )}
      </div>
      {screen === "chat" && (
        <button
          type="button"
          className="chatbot-end-button"
          onClick={onEndChat}
        >
          End Chat
        </button>
      )}
    </div>
  );
}
