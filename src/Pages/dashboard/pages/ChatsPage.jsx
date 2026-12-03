import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  useSearchParams,
} from 'react-router-dom';

import {
  ArrowLeft,
  MessageCircle,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';

import {
  chatsApi as api,
} from '../../../services/dashboard/chats.api';

import {
  useNotice,
} from '../../../components/dashboard/common/DashboardUI';

import './ChatsPage.css';
import './SharedInbox.css';

const channels = [
  { label: 'All', value: 'all' },
  { label: 'WhatsApp', value: 'whatsapp' },
  { label: 'Website Chat', value: 'webchat' },
  { label: 'Facebook', value: 'facebook' },
  { label: 'Instagram', value: 'instagram' },
];

function invalidateGeneration(ref) {
  ref.current += 1;
}

const customerName = row =>
  row?.customer?.display_name ||
  row?.customer?.full_name ||
  row?.customer?.name ||
  row?.customer_name ||
  (
    row?.channel === 'webchat'
      ? 'Website visitor'
      : 'Customer'
  );

const dateText = value => {
  if (!value) return '';

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString();
};

function getRows(data) {
  const rows =
    data?.items ||
    data?.conversations ||
    data?.messages;

  if (!Array.isArray(rows)) {
    throw new Error(
      'Unexpected conversation API response.'
    );
  }

  return rows;
}

function mergeRows(previous, incoming) {
  return [
    ...new Map(
      [...previous, ...incoming]
        .map(row => [row.id, row])
    ).values(),
  ];
}

function mergeMessages(previous, incoming) {
  return mergeRows(
    previous,
    incoming
  ).sort(
    (a, b) => Number(a.seq) - Number(b.seq)
  );
}

export default function ChatsPage() {
  const [params, setParams] =
    useSearchParams();

  const endpoint =
    params.get('endpoint_id') || '';

  const selectedId =
    params.get('conversation_id') || '';

  const { Notice, showNotice } =
    useNotice();

  const [rows, setRows] =
    useState([]);

  const [channel, setChannel] =
    useState('all');

  const [search, setSearch] =
    useState('');

  const [nextCursor, setNextCursor] =
    useState(null);

  const [loading, setLoading] =
    useState(true);

  const [loadingMore, setLoadingMore] =
    useState(false);

  const [listError, setListError] =
    useState('');

  const [detail, setDetail] =
    useState(null);

  const [messages, setMessages] =
    useState([]);

  const [detailLoading, setDetailLoading] =
    useState(false);

  const [detailError, setDetailError] =
    useState('');

  const [olderAvailable, setOlderAvailable] =
    useState(false);

  const [loadingOlder, setLoadingOlder] =
    useState(false);

  const [draft, setDraft] =
    useState('');

  const [sending, setSending] =
    useState(false);

  const [sendError, setSendError] =
    useState('');

  const [refresh, setRefresh] =
    useState(0);

  const listVersion = useRef(0);
  const detailVersion = useRef(0);
  const olderPagesLoaded = useRef(false);

  const afterSeq = useRef(0);
  const lastRead = useRef(0);
  const reading = useRef(false);

  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;

  const requestKey = useRef(null);
  const sendingLock = useRef(false);

  const scrollRef = useRef(null);
  const stickToBottom = useRef(true);
  const wake = useRef(() => {});

  const selectConversation = id => {
    const next = new URLSearchParams(params);

    if (id) {
      next.set('conversation_id', id);
    } else {
      next.delete('conversation_id');
    }

    setParams(next);
  };

  // Load and refresh conversation list.

  useEffect(() => {
    let active = true;
    let timer;
    let running = false;

    const generation =
      ++listVersion.current;

    const controller =
      new AbortController();

    olderPagesLoaded.current = false;

    setRows([]);
    setNextCursor(null);
    setLoading(true);
    setListError('');
    setLoadingMore(false);

    async function load() {
      if (!active || running) return;

      running = true;

      try {
        const data = await api.list({
          endpoint_id:
            endpoint || undefined,
          signal: controller.signal,
        });

        if (
          !active ||
          generation !== listVersion.current
        ) return;

        const incoming = getRows(data);

        setRows(old =>
          olderPagesLoaded.current
            ? mergeRows(
                incoming,
                old.filter(
                  row =>
                    !incoming.some(
                      item => item.id === row.id
                    )
                )
              )
            : incoming
        );

        if (!olderPagesLoaded.current) {
          setNextCursor(
            data.next_cursor || null
          );
        }

        setListError('');
      } catch (e) {
        if (active) {
          setListError(e.message);
        }
      } finally {
        running = false;

        if (active) {
          setLoading(false);

          timer = setTimeout(
            load,
            document.visibilityState === 'visible'
              ? 5000
              : 20000
          );
        }
      }
    }

    load();

    return () => {
      active = false;

      invalidateGeneration(listVersion);

      clearTimeout(timer);

      controller.abort();
    };
  }, [endpoint, refresh]);

  // Conversation list pagination.

  const loadMore = async () => {
    if (
      !nextCursor ||
      loadingMore ||
      loading
    ) return;

    const generation =
      listVersion.current;

    setLoadingMore(true);

    try {
      const data = await api.list({
        endpoint_id:
          endpoint || undefined,
        cursor: nextCursor,
      });

      if (
        generation !== listVersion.current
      ) return;

      olderPagesLoaded.current = true;

      setRows(old =>
        mergeRows(old, getRows(data))
      );

      setNextCursor(
        data.next_cursor || null
      );
    } catch (e) {
      if (
        generation === listVersion.current
      ) {
        setListError(e.message);
      }
    } finally {
      if (
        generation === listVersion.current
      ) {
        setLoadingMore(false);
      }
    }
  };

  // Load selected conversation and messages.

  useEffect(() => {
    const generation =
      ++detailVersion.current;

    let active = true;
    let timer;
    let running = false;

    const controller =
      new AbortController();

    setDetail(null);
    setMessages([]);
    setDetailError('');
    setSendError('');
    setDraft('');
    setSending(false);
    setLoadingOlder(false);

    requestKey.current = null;

    sendingLock.current = false;
    reading.current = false;
    afterSeq.current = 0;
    lastRead.current = 0;
    stickToBottom.current = true;

    setOlderAvailable(false);

    if (!selectedId) {
      setDetailLoading(false);

      return undefined;
    }

    setDetailLoading(true);

    async function poll() {
      if (!active || running) return;

      running = true;

      let interval =
        document.visibilityState === 'visible'
          ? 3000
          : 20000;

      try {
        const [header, data] =
          await Promise.all([
            api.get(
              selectedId,
              controller.signal
            ),
            api.messages(
              selectedId,
              {
                after_seq:
                  afterSeq.current || undefined,
                limit: 50,
                signal: controller.signal,
              }
            ),
          ]);

        if (
          !active ||
          generation !== detailVersion.current
        ) return;

        const incoming = getRows(data);

        const headerRow =
          header.conversation || header;

        setDetail(headerRow);

        lastRead.current = Math.max(
          lastRead.current,
          Number(headerRow.last_read_seq) || 0
        );

        if (afterSeq.current === 0) {
          setOlderAvailable(
            incoming.length === 50
          );
        }

        setMessages(old =>
          mergeMessages(old, incoming)
        );

        incoming.forEach(message => {
          afterSeq.current = Math.max(
            afterSeq.current,
            Number(message.seq) || 0
          );
        });

        setDetailError('');

        if (
          incoming.length === 50 &&
          data.has_more === true
        ) {
          interval = 0;
        }
      } catch (e) {
        if (active) {
          setDetailError(e.message);

          interval = 10000;
        }
      } finally {
        running = false;

        if (active) {
          setDetailLoading(false);

          timer = setTimeout(
            poll,
            interval
          );
        }
      }
    }

    wake.current = () => {
      clearTimeout(timer);

      if (!running) poll();
    };

    const listener = wake.current;

    document.addEventListener(
      'visibilitychange',
      listener
    );

    window.addEventListener(
      'online',
      listener
    );

    poll();

    return () => {
      active = false;

      invalidateGeneration(detailVersion);

      clearTimeout(timer);

      controller.abort();

      document.removeEventListener(
        'visibilitychange',
        listener
      );

      window.removeEventListener(
        'online',
        listener
      );

      wake.current = () => {};
    };
  }, [selectedId]);

  // Mark visible messages as read.

  const markVisibleRead = async () => {
    if (
      !selectedId ||
      !messages.length ||
      !stickToBottom.current ||
      reading.current ||
      document.visibilityState !== 'visible'
    ) return;

    const maxSeq = Math.max(
      ...messages.map(
        message => Number(message.seq) || 0
      )
    );

    if (maxSeq <= lastRead.current) {
      return;
    }

    const generation =
      detailVersion.current;

    reading.current = true;

    try {
      await api.markRead(
        selectedId,
        maxSeq
      );

      if (
        generation !== detailVersion.current
      ) return;

      lastRead.current = maxSeq;

      setRows(old =>
        old.map(row =>
          row.id === selectedId
            ? {
                ...row,
                unread_count: 0,
                last_read_seq: maxSeq,
              }
            : row
        )
      );
    } catch {
      // Keep the actual unread count unchanged.
      // The next inbox refresh can retry.
    } finally {
      if (
        generation === detailVersion.current
      ) {
        reading.current = false;
      }
    }
  };

  useEffect(() => {
    if (
      stickToBottom.current &&
      scrollRef.current
    ) {
      scrollRef.current.scrollTop =
        scrollRef.current.scrollHeight;
    }

    markVisibleRead();

    // Re-run when server messages or the
    // selected conversation change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, selectedId]);

  // Load older conversation messages.

  const loadOlder = async () => {
    if (
      !selectedId ||
      !messages.length ||
      loadingOlder
    ) return;

    const generation =
      detailVersion.current;

    const before = Math.min(
      ...messages.map(
        message => Number(message.seq)
      )
    );

    const element = scrollRef.current;

    const previousHeight =
      element?.scrollHeight || 0;

    const previousTop =
      element?.scrollTop || 0;

    stickToBottom.current = false;

    setLoadingOlder(true);

    try {
      const data =
        await api.messages(
          selectedId,
          {
            before_seq: before,
            limit: 50,
          }
        );

      if (
        generation !== detailVersion.current
      ) return;

      const incoming = getRows(data);

      setMessages(old =>
        mergeMessages(old, incoming)
      );

      setOlderAvailable(
        incoming.length === 50
      );

      requestAnimationFrame(() => {
        if (element) {
          element.scrollTop =
            previousTop +
            element.scrollHeight -
            previousHeight;
        }
      });
    } catch (e) {
      showNotice(e.message, 'error');
    } finally {
      if (
        generation === detailVersion.current
      ) {
        setLoadingOlder(false);
      }
    }
  };

  // Send manual customer reply.

  const send = async e => {
    e.preventDefault();

    const text = draft.trim();

    if (
      !selectedId ||
      !detail ||
      !text ||
      sendingLock.current
    ) return;

    const id = selectedId;

    const generation =
      detailVersion.current;

    if (
      requestKey.current?.text !== text ||
      requestKey.current?.conversation !== id
    ) {
      requestKey.current = {
        text,
        conversation: id,
        id: crypto.randomUUID(),
      };
    }

    sendingLock.current = true;

    setSending(true);
    setSendError('');

    try {
      await api.sendMessage(
        id,
        {
          client_message_id:
            requestKey.current.id,
          text,
        }
      );

      if (
        generation !== detailVersion.current
      ) return;

      setDraft('');

      requestKey.current = null;

      stickToBottom.current = true;

      wake.current();

      showNotice(
        'Message accepted.',
        'success'
      );
    } catch (e) {
      if (
        generation === detailVersion.current
      ) {
        setSendError(e.message);

        showNotice(
          e.message,
          'error'
        );
      }
    } finally {
      if (
        generation === detailVersion.current
      ) {
        sendingLock.current = false;

        setSending(false);
      }
    }
  };

  // Channel filter and conversation search.

  const visible = useMemo(
    () =>
      rows.filter(row => {
        const matchChannel =
          channel === 'all' ||
          row.channel === channel;

        const matchSearch =
          [
            customerName(row),
            row.customer?.phone_masked,
            row.channel,
            row.status,
            row.last_message?.text,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(
              search.trim().toLowerCase()
            );

        return matchChannel && matchSearch;
      }),
    [rows, channel, search]
  );

  const current =
    detail ||
    rows.find(
      row => row.id === selectedId
    );

  // Full contact information comes from the
  // authenticated conversation detail API.

  const customerEmail =
    detail?.customer?.email || '';

  const customerFullPhone =
    detail?.customer?.phone_e164 || '';

  return (
    <div className="dp-chats-screen">
      {Notice}

      <div
        className={`dp-chat-layout ${
          selectedId
            ? 'has-chat-selection'
            : ''
        }`}
      >
        <aside className="dp-chat-list">
          <div className="dp-chat-list-heading">
            <h2>Chats</h2>

            <button
              className="dp-secondary-button"
              aria-label="Refresh chats"
              onClick={() =>
                setRefresh(old => old + 1)
              }
              disabled={loading}
            >
              <RefreshCw size={15} />
            </button>
          </div>

          {endpoint && (
            <div className="si-filter-banner">
              <span>
                Website widget conversations
              </span>

              <button
                type="button"
                onClick={() => {
                  const next =
                    new URLSearchParams(params);

                  next.delete('endpoint_id');
                  next.delete('conversation_id');

                  setChannel('all');

                  setParams(next);
                }}
              >
                Show all inboxes
              </button>
            </div>
          )}

          <div className="dp-chat-search-area">
            <label className="dp-chat-search">
              <Search size={17} />

              <input
                type="search"
                placeholder="Search loaded conversations"
                value={search}
                onChange={e =>
                  setSearch(e.target.value)
                }
              />
            </label>
          </div>

          <div className="dp-chat-channel-tabs">
            {channels.map(item => (
              <button
                key={item.value}
                className={
                  channel === item.value
                    ? 'active'
                    : ''
                }
                onClick={() =>
                  setChannel(item.value)
                }
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="dp-chat-rows">
            {listError && (
              <p className="si-error" role="alert">
                {listError}
              </p>
            )}

            {loading && (
              <div className="dp-chat-loading">
                Loading conversations…
              </div>
            )}

            {!loading &&
              !visible.length && (
                <div className="dp-chat-empty-list">
                  <MessageCircle size={32} />

                  <h3>No conversations</h3>

                  <p>
                    Customer conversations
                    will appear here.
                  </p>
                </div>
              )}

            {visible.map(row => (
              <button
                type="button"
                key={row.id}
                className={`dp-chat-row ${
                  row.id === selectedId
                    ? 'active'
                    : ''
                }`}
                onClick={() =>
                  selectConversation(row.id)
                }
              >
                <span className="dp-chat-avatar">
                  {customerName(row)
                    .charAt(0)
                    .toUpperCase()}
                </span>

                <span className="dp-chat-row-copy">
                  <strong>
                    {customerName(row)}
                  </strong>

                  {/* Sidebar: masked phone only. */}

                  {row.customer?.phone_masked && (
                    <small>
                      {row.customer.phone_masked}
                    </small>
                  )}

                  {/* Preserve the last message preview. */}

                  {row.last_message?.text ? (
                    <small>
                      {row.last_message.text}
                    </small>
                  ) : !row.customer?.phone_masked ? (
                    <small>
                      {row.channel || 'Conversation'}
                    </small>
                  ) : null}
                </span>

                <span className="dp-chat-row-meta">
                  <small>
                    {row.status}
                  </small>

                  {row.unread_count > 0 && (
                    <span className="si-unread">
                      {row.unread_count}
                    </span>
                  )}
                </span>
              </button>
            ))}

            {nextCursor && (
              <button
                type="button"
                className="dp-secondary-button si-more"
                disabled={loadingMore}
                onClick={loadMore}
              >
                {loadingMore
                  ? 'Loading…'
                  : 'Load more conversations'}
              </button>
            )}
          </div>
        </aside>

        <main className="dp-chat-conversation">
          {selectedId ? (
            <div className="dp-chat-active-view">
              <header className="dp-chat-active-header">
                <button
                  className="dp-chat-back-button"
                  aria-label="Back to conversations"
                  onClick={() =>
                    selectConversation('')
                  }
                >
                  <ArrowLeft size={18} />
                </button>

                <span className="dp-chat-avatar">
                  {customerName(current)
                    .charAt(0)
                    .toUpperCase()}
                </span>

                <div className="dp-chat-header-user">
                  <strong>
                    {customerName(current)}
                  </strong>

                  <small>
                    {current?.channel}
                    {' · '}
                    {current?.status}
                    {' · '}
                    {String(
                      current?.control_mode || ''
                    ).replaceAll('_', ' ')}
                  </small>

                  {/* Customer email from detail API. */}

                  {customerEmail && (
                    <small>
                      {customerEmail}
                    </small>
                  )}

                  {/* Full phone number from detail API. */}

                  {customerFullPhone && (
                    <small>
                      {customerFullPhone}
                    </small>
                  )}
                </div>
              </header>

              <section
                className="dp-chat-message-list"
                ref={scrollRef}
                onScroll={e => {
                  const element = e.currentTarget;

                  stickToBottom.current =
                    element.scrollHeight -
                    element.scrollTop -
                    element.clientHeight < 60;

                  if (
                    stickToBottom.current
                  ) {
                    markVisibleRead();
                  }
                }}
              >
                {olderAvailable && (
                  <button
                    className="dp-secondary-button si-more"
                    disabled={loadingOlder}
                    onClick={loadOlder}
                  >
                    {loadingOlder
                      ? 'Loading…'
                      : 'Load older messages'}
                  </button>
                )}

                {detailLoading && (
                  <p>
                    Loading conversation…
                  </p>
                )}

                {detailError && (
                  <p
                    className="si-error"
                    role="alert"
                  >
                    {detailError}
                  </p>
                )}

                {!detailLoading &&
                  !messages.length &&
                  !detailError && (
                    <div className="dp-chat-message-empty">
                      <MessageCircle size={30} />

                      <p>
                        No messages in this conversation.
                      </p>
                    </div>
                  )}

                {messages.map(message => {
                  const inbound = [
                    'visitor',
                    'customer',
                    'user',
                    'inbound',
                  ].includes(
                    message.role ||
                    message.sender_type ||
                    message.direction
                  );

                  const role =
                    message.role ||
                    message.sender_type ||
                    message.direction;

                  return (
                    <article
                      key={message.id}
                      className={`dp-chat-message-bubble ${
                        inbound
                          ? ''
                          : 'outbound'
                      }`}
                    >
                      <small className="si-message-role">
                        {role}
                      </small>

                      <p>
                        {message.text ||
                          message.content ||
                          message.body ||
                          ''}
                      </p>

                      <time>
                        {dateText(
                          message.created_at
                        )}
                      </time>
                    </article>
                  );
                })}
              </section>

              {sendError && (
                <p
                  className="dp-chat-send-error"
                  role="alert"
                >
                  {sendError}
                </p>
              )}

              <form
                className="dp-chat-compose"
                onSubmit={send}
              >
                <input
                  type="text"
                  placeholder="Write a reply…"
                  aria-label="Reply message"
                  maxLength={2000}
                  value={draft}
                  disabled={
                    sending ||
                    !detail ||
                    detail.status === 'closed'
                  }
                  onChange={e =>
                    setDraft(e.target.value)
                  }
                />

                <button
                  className="dp-chat-send-button"
                  aria-label="Send reply"
                  disabled={
                    sending ||
                    !detail ||
                    detail.status === 'closed' ||
                    !draft.trim()
                  }
                >
                  <Send size={18} />
                </button>
              </form>
            </div>
          ) : (
            <div className="dp-chat-placeholder">
              <div className="dp-chat-placeholder-icon">
                <MessageCircle size={32} />
              </div>

              <h3>Select a conversation</h3>

              <p>
                View your customer messages
                and respond from one inbox.
              </p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}