import { useState } from "react";
import { Send } from "lucide-react";
export default function MessageInput({
  inputRef,
  isSending,
  onSendMessage,
  disabled,
  onTypingChange,
  onStopTyping,
}) {
  const [text, setText] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (!text.trim() || isSending || disabled) return;
    onStopTyping?.();
    const sent = await onSendMessage(text);
    if (sent) setText("");
  }
  return (
    <div className="chatbot-composer">
      <form className="chatbot-message-form" onSubmit={submit}>
        <input
          type="text"
          ref={inputRef}
          value={text}
          onChange={(e) => { setText(e.target.value); onTypingChange?.(e.target.value); }}
          onBlur={onStopTyping}
          maxLength={800}
          placeholder="Type a message..."
          disabled={isSending || disabled}
        />
        <button
          type="submit"
          className="chatbot-send-button"
          disabled={!text.trim() || isSending || disabled}
        >
          Send <Send size={15} />
        </button>
      </form>
    </div>
  );
}