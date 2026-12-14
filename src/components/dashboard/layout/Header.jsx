import './Header.css';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  useLocation,
  useNavigate,
} from 'react-router-dom';

import {
  ArrowLeft,
  Bell,
  ChevronDown,
  ChevronRight,
  LifeBuoy,
  Lightbulb,
  LogOut,
  Package,
  Search,
  ShoppingCart,
  UserRound,
  X,
  MessageSquare,
  Settings2,
  CheckCheck,
  Brain,
} from 'lucide-react';

import {
  allDashboardItems,
} from './navigation';

import {
  useAuth,
} from '../../../context/AuthContext';

import {
  useNotifications,
} from '../../../context/NotificationContext';

import {
  resolveNotificationGoto,
} from '../../../utils/notificationNavigation';

import {
  useOptionalDashboardToast,
} from '../common/DashboardToastProvider';

const searchLinkDefinitions = [
  { id: 'ai-usage', label: 'AI Usage', icon: Brain, keywords: 'ai requests tokens activity usage' },
  {
    id: 'customers',
    label: 'Browse Customers',
    icon: UserRound,
    keywords: 'customer contact people client',
  },
  {
    id: 'orders',
    label: 'Browse Orders',
    icon: ShoppingCart,
    keywords: 'order sale purchase cart',
  },
  {
    id: 'products',
    label: 'Browse Products',
    icon: Package,
    keywords: 'product item inventory box',
  },
];

function getUserName(user) {
  return (
    user?.full_name ||
    user?.name ||
    [
      user?.first_name,
      user?.last_name,
    ].filter(Boolean).join(' ') ||
    ''
  );
}

function formatNotificationTime(value) {
  if (!value) return 'Recently';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return 'Recently';
  }

  return new Intl.DateTimeFormat(
    undefined,
    {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }
  ).format(date);
}

export default function Header() {
  const navigate = useNavigate();
  const location = useLocation();

  const { user, signOut } = useAuth();

  const toast =
    useOptionalDashboardToast();

  const {
    owner,
    canViewAiUsage,
    notifications,
    unreadCount,
    loading: notificationsLoading,
    error: notificationsError,
    reload,
    markRead,
    markAllRead,
  } = useNotifications();

  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] =
    useState(false);

  const [highlightedIndex, setHighlightedIndex] =
    useState(-1);

  const [profileOpen, setProfileOpen] =
    useState(false);

  const [notificationsOpen, setNotificationsOpen] =
    useState(false);

  const [loggingOut, setLoggingOut] =
    useState(false);

  const [failedAvatar, setFailedAvatar] =
    useState('');

  const [notificationBusy, setNotificationBusy] =
    useState(false);

  const searchAnchorRef = useRef(null);
  const searchInputRef = useRef(null);
  const profileRef = useRef(null);
  const notificationRef = useRef(null);

  const notificationLock = useRef(false);

  const quickLinks = useMemo(
    () =>
      searchLinkDefinitions
        .map(link => ({
          ...link,
          route:
            allDashboardItems.find(
              item => item.id === link.id
            ),
        }))
        .filter(link => link.route && (!link.route.ownerOnly || canViewAiUsage)),
    [canViewAiUsage]
  );

  const filteredQuickLinks = useMemo(
    () => {
      const normalized =
        query.trim().toLowerCase();

      if (!normalized) {
        return quickLinks;
      }

      return quickLinks.filter(link =>
        `${link.label} ${link.id} ${link.keywords}`
          .toLowerCase()
          .includes(normalized)
      );
    },
    [query, quickLinks]
  );

  useEffect(() => {
    document.documentElement
      .removeAttribute('data-theme');

    window.localStorage
      .removeItem('bellbee-theme');
  }, []);

  useEffect(() => {
    if (notificationsOpen && owner) {
      reload();
    }
  }, [
    notificationsOpen,
    owner,
    reload,
  ]);

  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();

      setHighlightedIndex(-1);
    }
  }, [searchOpen]);

  useEffect(() => {
    const onKeyDown = event => {
      if (
        (
          event.ctrlKey ||
          event.metaKey
        ) &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault();

        setSearchOpen(true);
        setProfileOpen(false);
        setNotificationsOpen(false);
      }

      if (event.key === 'Escape') {
        setSearchOpen(false);
        setProfileOpen(false);
        setNotificationsOpen(false);
      }
    };

    const closeMenus = event => {
      if (
        searchAnchorRef.current &&
        !searchAnchorRef.current.contains(
          event.target
        )
      ) {
        setSearchOpen(false);
      }

      if (
        profileRef.current &&
        !profileRef.current.contains(
          event.target
        )
      ) {
        setProfileOpen(false);
      }

      if (
        notificationRef.current &&
        !notificationRef.current.contains(
          event.target
        )
      ) {
        setNotificationsOpen(false);
      }
    };

    window.addEventListener(
      'keydown',
      onKeyDown
    );

    document.addEventListener(
      'mousedown',
      closeMenus
    );

    return () => {
      window.removeEventListener(
        'keydown',
        onKeyDown
      );

      document.removeEventListener(
        'mousedown',
        closeMenus
      );
    };
  }, []);

  const closeSearch = () => {
    setSearchOpen(false);
    setHighlightedIndex(-1);
  };

  const openSearch = () => {
    setSearchOpen(true);
    setProfileOpen(false);
    setNotificationsOpen(false);
  };

  const goTo = id => {
    navigate(
      id
        ? `/dashboard/${id}`
        : '/dashboard'
    );

    setQuery('');
    setSearchOpen(false);
    setProfileOpen(false);
    setNotificationsOpen(false);
    setHighlightedIndex(-1);
  };

  const handleSearchSubmit = () => {
    if (
      !query.trim() ||
      !filteredQuickLinks.length
    ) return;

    const selected =
      filteredQuickLinks[
        highlightedIndex
      ] ||
      filteredQuickLinks[0];

    goTo(selected.id);
  };

  const handleSearchKeyDown = e => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();

      setHighlightedIndex(current =>
        current >=
          filteredQuickLinks.length - 1
          ? 0
          : current + 1
      );
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();

      setHighlightedIndex(current =>
        current <= 0
          ? filteredQuickLinks.length - 1
          : current - 1
      );
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      handleSearchSubmit();
    }
  };

  const handleBack = () => {
    const index =
      window.history.state?.idx;

    if (
      Number.isInteger(index) &&
      index > 0
    ) {
      navigate(-1);
      return;
    }

    navigate('/dashboard');
  };

  const handleLogout = async () => {
    if (loggingOut) return;

    setLoggingOut(true);

    try {
      await signOut();

      setProfileOpen(false);

      navigate('/signin', {
        replace: true,
      });
    } catch (e) {
      toast?.error(
        'Could not sign out',
        e.message
      );
    } finally {
      setLoggingOut(false);
    }
  };

  const openNotification = async row => {
    if (notificationLock.current) return;

    notificationLock.current = true;
    setNotificationBusy(true);

    try {
      await markRead(row.id);

      setNotificationsOpen(false);

      navigate(
        resolveNotificationGoto(
          row.data?.goto,
          row.data
        )
      );
    } catch (e) {
      toast?.error(
        'Could not open notification',
        e.message
      );
    } finally {
      notificationLock.current = false;

      setNotificationBusy(false);
    }
  };

  const readAll = async () => {
    if (notificationLock.current) return;

    notificationLock.current = true;
    setNotificationBusy(true);

    try {
      await markAllRead();

      toast?.success(
        'All notifications marked as read'
      );
    } catch (e) {
      toast?.error(
        'Could not update notifications',
        e.message
      );
    } finally {
      notificationLock.current = false;

      setNotificationBusy(false);
    }
  };

  const fullName =
    getUserName(user);

  const email =
    user?.email || '';

  const initial =
    (fullName || email || 'U')
      .trim()
      .charAt(0)
      .toUpperCase();

  const avatarUrl =
    user?.avatar_url;

  const avatar =
    avatarUrl &&
    avatarUrl !== failedAvatar
      ? (
        <img
          className="db-account-avatar-image"
          src={avatarUrl}
          alt=""
          onError={() =>
            setFailedAvatar(avatarUrl)
          }
        />
      )
      : initial;

  const isDashboardHome =
    location.pathname.replace(/\/+$/, '') ===
    '/dashboard';

  return (
    <header
      className={`db-header ${
        searchOpen
          ? 'db-search-open'
          : ''
      }`}
    >
      {searchOpen && (
        <button
          type="button"
          className="db-search-backdrop"
          onClick={closeSearch}
          aria-label="Close search"
          tabIndex={-1}
        />
      )}

      <div className="db-header-left">
        {!isDashboardHome && (
          <button
            type="button"
            className="db-mobile-back-button"
            onClick={handleBack}
            aria-label="Go back to previous page"
          >
            <ArrowLeft size={19} />
          </button>
        )}

        <button
          type="button"
          className="db-mobile-brand"
          onClick={() =>
            navigate('/dashboard')
          }
          aria-label="Bellbee dashboard"
        >
          <MessageSquare size={19} />
          <strong>Bellbee</strong>
        </button>

        <button
          type="button"
          className="db-mobile-search-button"
          onClick={openSearch}
          aria-label="Search dashboard"
          aria-expanded={searchOpen}
        >
          <Search size={18} />
        </button>

        <div
          ref={searchAnchorRef}
          className={`db-search-anchor ${
            searchOpen ? 'is-open' : ''
          }`}
        >
          <button
            type="button"
            className="db-search-wrap"
            onClick={openSearch}
            aria-label="Open dashboard search"
            aria-haspopup="dialog"
            aria-expanded={searchOpen}
          >
            <Search size={17} />

            <span>
              Search dashboard sections...
            </span>

            <kbd>Ctrl K</kbd>
          </button>

          {searchOpen && (
            <section
              className="db-search-overlay"
              role="dialog"
              aria-label="Dashboard search"
            >
              <div className="db-search-overlay-input">
                <button
                  type="button"
                  className="db-search-submit"
                  onClick={handleSearchSubmit}
                  disabled={
                    !query.trim() ||
                    !filteredQuickLinks.length
                  }
                  aria-label="Open matching page"
                >
                  <Search size={18} />
                </button>

                <input
                  ref={searchInputRef}
                  type="search"
                  placeholder="Search customers, orders, products, conversations..."
                  value={query}
                  onChange={e => {
                    setQuery(e.target.value);
                    setHighlightedIndex(-1);
                  }}
                  onKeyDown={handleSearchKeyDown}
                  aria-label="Search dashboard"
                  aria-controls="db-search-quick-links"
                />

                {query && (
                  <button
                    type="button"
                    className="db-search-clear"
                    onClick={() => {
                      setQuery('');
                      setHighlightedIndex(-1);

                      searchInputRef.current?.focus();
                    }}
                    aria-label="Clear search"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>

              <p className="db-search-section-label">
                Quick Links
              </p>

              <div
                id="db-search-quick-links"
                className="db-search-quick-links"
              >
                {filteredQuickLinks.length ? (
                  filteredQuickLinks.map(
                    (item, index) => {
                      const Icon = item.icon;

                      return (
                        <button
                          key={item.id}
                          type="button"
                          className={`db-search-quick-link ${
                            highlightedIndex === index
                              ? 'is-highlighted'
                              : ''
                          }`}
                          onMouseEnter={() =>
                            setHighlightedIndex(index)
                          }
                          onClick={() =>
                            goTo(item.id)
                          }
                        >
                          <span className="db-search-quick-link-icon">
                            <Icon size={17} />
                          </span>

                          <span>{item.label}</span>

                          <ChevronRight
                            size={15}
                            className="db-search-quick-link-arrow"
                          />
                        </button>
                      );
                    }
                  )
                ) : (
                  <div className="db-search-no-results">
                    <Search size={17} />

                    <p>
                      No results found for
                      {' '}
                      '{query.trim()}'
                    </p>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      </div>

      <div className="db-header-actions">
        <button
          type="button"
          className="db-header-link"
          onClick={() =>
            goTo('suggestions')
          }
        >
          <Lightbulb size={16} />
          <span>Suggestion Box</span>
        </button>

        {owner && (
          <div
            className="db-notification-anchor"
            ref={notificationRef}
          >
            <button
              type="button"
              className={`db-header-icon-button ${
                notificationsOpen
                  ? 'is-open'
                  : ''
              }`}
              onClick={() => {
                setNotificationsOpen(
                  old => !old
                );

                setProfileOpen(false);
                setSearchOpen(false);
              }}
              aria-label={`Notifications${
                unreadCount
                  ? `, ${unreadCount} unread`
                  : ''
              }`}
              aria-expanded={notificationsOpen}
            >
              <Bell size={18} />

              {unreadCount > 0 && (
                <span className="db-notification-count">
                  {
                    unreadCount > 99
                      ? '99+'
                      : unreadCount
                  }
                </span>
              )}
            </button>

            {notificationsOpen && (
              <div className="db-notification-dropdown">
                <div className="db-notification-dropdown-heading">
                  <strong>Notifications</strong>

                  <span>
                    {unreadCount} unread
                  </span>
                </div>

                {notificationsError && (
                  <div className="db-notification-empty">
                    <p>
                      {notificationsError}
                    </p>

                    <button
                      type="button"
                      className="dp-secondary-button"
                      onClick={reload}
                    >
                      Retry
                    </button>
                  </div>
                )}

                {notificationsLoading &&
                  !notifications.length ? (
                    <div className="db-notification-empty">
                      <Bell size={20} />
                      <strong>
                        Loading notifications
                      </strong>
                    </div>
                  ) : notifications.length ? (
                    <div className="db-notification-preview-list">
                      {notifications
                        .slice(0, 5)
                        .map(row => (
                          <button
                            type="button"
                            key={row.id}
                            disabled={notificationBusy}
                            className={`db-notification-preview ${
                              row.is_read
                                ? ''
                                : 'unread'
                            }`}
                            onClick={() =>
                              openNotification(row)
                            }
                          >
                            <span className="db-notification-preview-dot" />

                            <span className="db-notification-preview-copy">
                              <strong>
                                {row.title}
                              </strong>

                              <small>
                                {row.message}
                              </small>

                              <time>
                                {formatNotificationTime(
                                  row.updated_at ||
                                  row.created_at
                                )}
                              </time>
                            </span>
                          </button>
                        ))}
                    </div>
                  ) : !notificationsError ? (
                    <div className="db-notification-empty">
                      <span>
                        <Bell size={20} />
                      </span>

                      <strong>
                        No notifications yet
                      </strong>

                      <p>
                        When there is something new,
                        you will see it here.
                      </p>
                    </div>
                  ) : null}

                {unreadCount > 0 && (
                  <button
                    type="button"
                    className="db-notification-dropdown-footer"
                    disabled={notificationBusy}
                    onClick={readAll}
                  >
                    Mark all as read

                    <CheckCheck size={15} />
                  </button>
                )}

                <button
                  type="button"
                  className="db-notification-dropdown-footer"
                  onClick={() =>
                    goTo('notifications')
                  }
                >
                  Show all notifications

                  <ChevronRight size={15} />
                </button>

                <button
                  type="button"
                  className="db-notification-dropdown-footer"
                  onClick={() =>
                    goTo('settings/notifications')
                  }
                >
                  Notification settings

                  <Settings2 size={15} />
                </button>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          className="db-header-link"
          onClick={() =>
            goTo('support')
          }
        >
          <LifeBuoy size={16} />
          <span>Support</span>
        </button>

        <div
          className="db-menu-anchor"
          ref={profileRef}
        >
          <button
            type="button"
            className={`db-header-avatar ${
              profileOpen
                ? 'is-open'
                : ''
            }`}
            onClick={() => {
              setProfileOpen(old => !old);
              setNotificationsOpen(false);
              setSearchOpen(false);
            }}
            aria-label="Open profile menu"
            aria-expanded={profileOpen}
          >
            <span className="db-avatar-initial">
              {avatar}
            </span>

            <ChevronDown
              size={13}
              className={
                profileOpen
                  ? 'is-rotated'
                  : ''
              }
            />
          </button>

          {profileOpen && (
            <div className="db-dropdown db-profile-dropdown">
              <div className="db-profile-summary">
                <span>{avatar}</span>

                <div>
                  <strong>
                    {fullName || 'My account'}
                  </strong>

                  <small>
                    {email || 'Account details'}
                  </small>
                </div>
              </div>

              <div className="db-profile-menu-divider" />

              <button
                type="button"
                onClick={() =>
                  goTo('profile')
                }
              >
                <UserRound size={16} />
                Profile
              </button>

              {owner && (
                <button
                  type="button"
                  onClick={() =>
                    goTo('settings/notifications')
                  }
                >
                  <Bell size={16} />
                  Notification Settings
                </button>
              )}

              <button
                type="button"
                className="db-signout-button"
                disabled={loggingOut}
                onClick={handleLogout}
              >
                <LogOut size={16} />

                {
                  loggingOut
                    ? 'Signing out…'
                    : 'Sign out'
                }
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}