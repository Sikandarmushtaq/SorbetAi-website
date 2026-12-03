import {
  useEffect,
  useState,
} from 'react';

import {
  ArrowLeft,
  MessageCircle,
  Monitor,
  Send,
  Smartphone,
  X,
} from 'lucide-react';

import {
  CONTACT_FIELDS,
  EMPTY_CONTACT,
  contrastColor,
  hasPrechatFields,
  normalizePrechat,
  validHex,
} from '../../../utils/widgetPrechat';

export default function WebsiteWidgetPreview({
  settings,
  iconUrl,
}) {
  const modes = normalizePrechat(
    settings.prechat_fields
  );

  const hasForm = hasPrechatFields(modes);

  const [view, setView] =
    useState(hasForm ? 'form' : 'chat');

  const [open, setOpen] =
    useState(true);

  const [device, setDevice] =
    useState('desktop');

  const [contact, setContact] =
    useState(EMPTY_CONTACT);

  const [draft, setDraft] =
    useState('');

  const [messages, setMessages] =
    useState([]);

  const [failedIcon, setFailedIcon] =
    useState('');

  useEffect(() => {
    setView(hasForm ? 'form' : 'chat');
  }, [hasForm]);

  const color = validHex(settings.brand_color)
    ? settings.brand_color
    : '#173F32';

  const icon = iconUrl &&
    failedIcon !== iconUrl
    ? (
      <img
        src={iconUrl}
        alt=""
        onError={() =>
          setFailedIcon(iconUrl)
        }
      />
    )
    : <MessageCircle size={24} />;

  const sendPreview = value => {
    const text = value.trim();

    if (!text) return;

    setMessages(old => [
      ...old,
      {
        id: crypto.randomUUID(),
        text,
      },
    ]);

    setDraft('');
  };

  return (
    <section className="wc-panel wc-preview-panel">
      <div className="wc-preview-topline">
        <div>
          <h2>Live preview</h2>

          <small>
            {settings.name || 'Your website widget'}
          </small>
        </div>

        <div className="wc-device-switch">
          <button
            type="button"
            aria-label="Desktop preview"
            aria-pressed={device === 'desktop'}
            onClick={() =>
              setDevice('desktop')
            }
          >
            <Monitor size={17} />
          </button>

          <button
            type="button"
            aria-label="Mobile preview"
            aria-pressed={device === 'mobile'}
            onClick={() =>
              setDevice('mobile')
            }
          >
            <Smartphone size={17} />
          </button>
        </div>
      </div>

      {hasForm && (
        <div className="wc-preview-tabs">
          <button
            type="button"
            className={
              view === 'form' ? 'active' : ''
            }
            onClick={() => {
              setOpen(true);
              setView('form');
            }}
          >
            Pre-chat Form
          </button>

          <button
            type="button"
            className={
              view === 'chat' ? 'active' : ''
            }
            onClick={() => {
              setOpen(true);
              setView('chat');
            }}
          >
            Chat Window
          </button>
        </div>
      )}

      <div
        className={`wc-preview-stage ${
          device === 'mobile'
            ? 'is-mobile'
            : ''
        }`}
      >
        {open ? (
          <div className="wc-preview-window">
            <header
              className="wc-preview-window-header"
              style={{
                backgroundColor: color,
                color: contrastColor(color),
              }}
            >
              <span className="wc-preview-avatar">
                {icon}
              </span>

              <div>
                <strong>Chat with us</strong>

                {settings.expected_reply_time && (
                  <small>
                    {settings.expected_reply_time}
                  </small>
                )}
              </div>

              <button
                type="button"
                aria-label="Close preview"
                onClick={() => setOpen(false)}
              >
                <X size={19} />
              </button>
            </header>

            <div className="wc-preview-window-body">
              <div className="wc-preview-message">
                {settings.greeting ||
                  'Your greeting appears here.'}
              </div>

              {hasForm && view === 'form' ? (
                <div className="wc-preview-form">
                  <strong>
                    Before we get started
                  </strong>

                  <p>
                    Please share your details.
                  </p>

                  {CONTACT_FIELDS
                    .filter(
                      field =>
                        modes[field.key] !== 'off'
                    )
                    .map(field => (
                      <label key={field.key}>
                        <span>
                          {field.label}

                          {modes[field.key] ===
                          'required' ? (
                            <b className="wc-required">
                              {' '}*
                            </b>
                          ) : (
                            <small> (Optional)</small>
                          )}
                        </span>

                        <input
                          type={field.type}
                          placeholder={field.placeholder}
                          value={contact[field.key]}
                          onChange={e =>
                            setContact(old => ({
                              ...old,
                              [field.key]:
                                e.target.value,
                            }))
                          }
                        />
                      </label>
                    ))}

                  <button
                    type="button"
                    className="wc-primary-button"
                    onClick={() =>
                      setView('chat')
                    }
                  >
                    Start Conversation
                  </button>

                  <small>
                    Preview only. Contact details
                    will not be submitted.
                  </small>
                </div>
              ) : (
                <>
                  {hasForm && (
                    <button
                      type="button"
                      className="wc-preview-back"
                      onClick={() =>
                        setView('form')
                      }
                    >
                      <ArrowLeft size={14} />
                      Back to Form Preview
                    </button>
                  )}

                  {!messages.length && (
                    <div className="wc-preview-quick-replies">
                      {(settings.quick_replies || [])
                        .map(reply => (
                          <button
                            type="button"
                            key={reply}
                            onClick={() =>
                              sendPreview(reply)
                            }
                          >
                            {reply}
                          </button>
                        ))}
                    </div>
                  )}

                  {messages.map(message => (
                    <div
                      className="wc-preview-message wc-preview-outgoing"
                      key={message.id}
                    >
                      {message.text}
                    </div>
                  ))}
                </>
              )}
            </div>

            {(!hasForm || view === 'chat') && (
              <form
                className="wc-preview-compose"
                onSubmit={e => {
                  e.preventDefault();
                  sendPreview(draft);
                }}
              >
                <input
                  aria-label="Preview message"
                  placeholder="Type your message…"
                  value={draft}
                  maxLength={2000}
                  onChange={e =>
                    setDraft(e.target.value)
                  }
                />

                <button
                  aria-label="Send preview message"
                  disabled={!draft.trim()}
                >
                  <Send size={17} />
                </button>
              </form>
            )}

            <footer>
              Powered by Bellbee AI
            </footer>
          </div>
        ) : (
          <button
            className="wc-preview-bubble"
            type="button"
            style={{
              backgroundColor: color,
              color: contrastColor(color),
            }}
            onClick={() => setOpen(true)}
            aria-label="Open widget preview"
          >
            {icon}
          </button>
        )}
      </div>

      <p className="wc-preview-note">
        {hasForm
          ? 'Click Start Conversation to preview the chat experience. You can return to the pre-chat form at any time.'
          : 'Your visitors will enter the chat directly.'}
      </p>

      <p className="wc-preview-note">
        Preview mode does not send messages
        to AI or consume credits.
      </p>
    </section>
  );
}