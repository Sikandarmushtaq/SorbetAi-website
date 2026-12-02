import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  CalendarDays,
  FileText,
} from "lucide-react";

import Footer from "../../components/Footer";

import "../terms/TermsOfService.css";
import "./PrivacyPolicy.css";

const PRIVACY_PATH = "/privacy-policy";
const LAST_UPDATED = "13 November 2026";

/* ==========================================
   PRIVACY POLICY CONTENT
   ========================================== */

const sections = [
  {
    id: "introduction",
    title: "Introduction",
    paragraphs: [
      `Bellbee is a customer messaging platform for WhatsApp, Facebook Messenger, Instagram and website chat, provided by Cybersol360, operating as Cybersol360 Ltd (registered in England and Wales) and Cybersol360 (Pakistan). Together referred to as “Cybersol360,” “we,” or “us.” Cybersol360 is the data controller for information collected from business owners using Bellbee, and acts as a data processor on behalf of those businesses for their end-customers’ data.`,

      `This policy applies to business owners who register for a Bellbee account, end-customers who message a business through Bellbee’s AI assistant on WhatsApp, Facebook Messenger, Instagram or website chat, and visitors to our websites. If you’re an end-customer with questions about how your data is used by a specific business, contact that business directly. If they don’t respond, email us at privacy@cybersol360.com.`,
    ],
  },

  {
    id: "general-information",
    title: "General information we collect",
    paragraphs: [
      `When you visit our website or contact us about our other services, including IT procurement, data analysis, cybersecurity, or related consulting, we collect the information you provide directly, such as your name, company, email, and the details of your enquiry, along with standard technical data like IP address and browser type. We use this to respond to your enquiry, deliver any service you engage us for, and improve our website. We don’t sell this information or share it for anyone else’s marketing.`,
    ],
  },

  {
    id: "bellbee-data",
    title: "Bellbee: Data we collect and how we use it",
    paragraphs: [
      `Bellbee is Cybersol360’s customer messaging product. This section describes what happens specifically when you use Bellbee, whether as a business owner with a Bellbee account or as an end-customer messaging a Bellbee-powered business.`,

      `From business owners, we collect your name, business details, contact info, login credentials (stored as a secure hash, never in plain text), billing and subscription info (card details are handled entirely by our payment processor, never stored by us), and technical and usage data like IP address and login activity.`,

      `From end-customers who message a Bellbee-powered business, we collect your WhatsApp number (stored encrypted, never shown or logged in plain text), your WhatsApp display name, your message content, and any appointment or order details you provide through the chat. If you’re an end-customer with questions about how your data is used by a specific business, contact that business directly. If they don’t respond, email privacy@cybersol360.com.`,
    ],
  },

  {
    id: "how-we-use-data",
    title: "We use Bellbee data to run the service",
    paragraphs: [
      `Connecting your WhatsApp number to our AI assistant, generating replies, storing your conversation, order, and appointment history, processing payments, and sending account-related emails. We also use aggregated, anonymized usage data to improve the product. This is never tied back to an identifiable person or business, and we never sell personal data to anyone. You can object to this aggregate use by emailing privacy@cybersol360.com.`,
    ],
  },

  {
    id: "ai-disclosure",
    title: "AI disclosure",
    paragraphs: [
      `Messages sent to a Bellbee-powered business are read and replied to by an AI system, which may not always respond perfectly. Businesses using Bellbee are required to disclose that automation is in use, and customers can type “HUMAN” at any time to reach a person instead.`,
    ],
  },

  {
    id: "data-sharing",
    title: "Who we share Bellbee data with",
    paragraphs: [
      `Meta and WhatsApp (to send and receive messages on WhatsApp, Messenger and Instagram), our AI provider, OpenAI (to write replies: it receives the recent messages of a conversation, photos and voice notes a customer sends, and a name or delivery address only if the customer gave it in the chat; it never receives phone numbers or Facebook or Instagram IDs), our payment processor (for billing), and our email provider (for account notifications). All are bound by data protection obligations. We never sell data or share it for anyone else’s marketing.`,
    ],
  },

  {
    id: "cookies",
    title: "Cookies",
    paragraphs: [
      `Our website and the Bellbee dashboard use standard session cookies necessary for login, and anonymized analytics. We don’t use advertising cookies or share cookie data with ad networks.`,
    ],
  },

  {
    id: "data-processing-location",
    title: "Where data is processed",
    paragraphs: [
      `Some of our providers operate outside Pakistan and the UK, including in the US. By using our services or products you acknowledge your data may be processed internationally. We require contractual safeguards from every provider we use.`,
    ],
  },

  {
    id: "data-retention",
    title: "How long we keep it",
    paragraphs: [
      `Bellbee account data is kept for as long as your subscription is active, and up to 30 days after cancellation. Conversation memory used for AI context expires after 24 hours of inactivity. Security logs are kept 90 days. Payment records are kept 6 years as required by law. For general business enquiries, we keep your information only as long as needed to respond or deliver the service you’ve engaged us for.`,
    ],
  },

  {
    id: "your-rights",
    title: "Your rights",
    paragraphs: [
      `You can ask us for a copy of your data, ask us to correct it, ask us to delete it, export your Bellbee order and appointment history from your dashboard, or object to how we use it. End-customers can ask the business they messaged to delete their conversation history. If the business doesn’t respond within 30 days, email privacy@cybersol360.com and we’ll handle it directly. Email privacy@cybersol360.com for any of this; we respond within 30 days and may ask you to verify your identity first. If you’re not satisfied with how we’ve handled your request, you also have the right to lodge a complaint with your local data protection authority, for example the Information Commissioner’s Office (ICO) in the UK, or the relevant supervisory authority in your country.`,
    ],
  },

  {
    id: "security",
    title: "Security",
    paragraphs: [
      `We encrypt stored phone numbers, enforce HTTPS everywhere, use token-based authentication, and protect our admin panel with two-factor authentication and login lockouts.`,
    ],
  },

  {
    id: "children",
    title: "Children",
    paragraphs: [
      `Our products and services are intended for businesses and professionals, not individuals under 18. We don’t knowingly collect data from minors.`,
    ],
  },

  {
    id: "whatsapp-meta-compliance",
    title: "WhatsApp and Meta compliance (Bellbee)",
    paragraphs: [
      `We operate under Meta’s WhatsApp Business Policy. Business owners are responsible for getting proper consent from their customers before messaging them and for not using Bellbee for spam or prohibited content.`,
    ],
  },

  {
    id: "facebook-instagram-messenger",
    title: "Facebook, Instagram and Messenger (Bellbee)",
    paragraphs: [
      `A business using Bellbee can connect its Facebook Page and the Instagram professional account linked to that Page. Bellbee then receives that business’s Messenger messages, Instagram Direct messages and comments on its own posts through Meta’s official Messenger Platform and Instagram APIs, so the business can answer them from one inbox, with its AI assistant or its own staff. For these messages Cybersol360 Ltd (United Kingdom) acts as a processor for the business, which is the controller of its customers’ data. For the business owner’s own Facebook connection, Cybersol360 Ltd is the controller.`,
    ],
  },

  {
    id: "data-received-from-meta",
    title: "What we receive from Meta",
    paragraphs: [
      `When a business connects its Page, we receive the Page’s name and ID, the linked Instagram account’s ID and username, and an access token for the Page, which we store encrypted and never show to anyone. We do not keep the personal Facebook login token of the person who connected the Page. When someone writes to or comments on that business, we receive the message or comment, the time it was sent, the IDs Meta gives that person for that Page or account, the photos, videos, voice notes or files they send, any story they reply to or mention the business in, and, if the conversation started from an advert, the advert’s details. We also read the person’s name, or their Instagram username, from Meta so the business can see who it is talking to. We do not receive their phone number or email address from Meta, and we do not read their friends, other posts, or anything outside their conversation with that business.`,
    ],
  },

  {
    id: "facebook-instagram-data-usage",
    title: "How we use Facebook and Instagram data",
    paragraphs: [
      `Only to run the service for the business: to show conversations and comments in its Bellbee inbox, to let its AI assistant and staff reply, take orders and book appointments, to reply to, hide or privately answer comments on its own posts when the business or its settings ask for that, to check that the Page connection still works, and to keep the service secure. We only reply in conversations the customer started, within the time Meta allows. We do not use this data for advertising, we do not sell it, and we do not use it to build profiles of people across businesses.`,
    ],
  },

  {
    id: "data-access-and-processors",
    title: "Who sees it and who processes it for us",
    paragraphs: [
      `The business and its staff see their own customers’ conversations; other businesses on Bellbee never do. To write AI replies, we send our AI provider, OpenAI, the conversation’s recent messages, any photo the customer sends, voice notes (to turn them into text), the business’s own information, and, if the customer gave them in the chat, their name and delivery address. We do not send OpenAI the customer’s Facebook or Instagram ID or their Facebook profile name. OpenAI processes this on our behalf under its data processing terms. Messages are sent back through Meta, which handles them under its own terms. Our hosting provider stores the data for us.`,
    ],
  },

  {
    id: "facebook-instagram-data-retention",
    title: "How long we keep Facebook and Instagram data",
    paragraphs: [
      `Conversations, comments and the files customers send are kept for as long as the business keeps its Bellbee account, so the business can see its history. They are deleted when the business deletes its account, or earlier if the business asks us to. A technical record of each delivery from Meta (with no message content) is kept for 30 days. A cached copy of a person’s name or username from Meta expires after one day. Stored voice notes are deleted after 30 days.`,
    ],
  },

  {
    id: "disconnect-facebook-data",
    title: "Disconnecting and deleting your Facebook data",
    paragraphs: [
      `A business owner can disconnect the Page at any time in Bellbee (Channels, Facebook & Instagram, Disconnect). Bellbee then stops receiving that Page’s messages and deletes the Page’s access token. You can also remove Bellbee from Facebook: in your Facebook settings under Business integrations, or, for a Page connected through a business portfolio, in Meta Business Suite under Settings, Integrations, Connected apps. When you remove Bellbee and ask Facebook to delete your data, Facebook tells us automatically. We then disconnect the Pages you connected, delete their access tokens and the Facebook ID we held for you, and give Facebook a confirmation code. You can check the result at the status link Facebook shows you. Conversations a business had with its customers belong to that business and stay in its account until the business deletes its account or asks us to delete them. To delete a whole Bellbee account and everything in it, follow the “Delete your Bellbee account and data” section below.`,
    ],
  },

  {
    id: "end-customer-rights",
    title: "If you messaged a business that uses Bellbee",
    paragraphs: [
      `Your messages to that business are the business’s records. To see, correct or delete them, contact the business first. If it does not respond within 30 days, email privacy@cybersol360.com and we will help. Under UK data protection law you can ask for access to your data, correction, deletion, restriction, or a copy in a portable format, and you can object to how it is used. You can complain to the Information Commissioner’s Office (ico.org.uk) or the data protection authority in your country.`,
    ],
  },

  {
    id: "legal-basis",
    title: "Legal basis",
    paragraphs: [
      `For business owners, we process this data to perform our contract with them. For their customers, the business decides the purpose, and we process the data on its instructions. Keeping the service secure and preventing abuse is our legitimate interest.`,
    ],
  },

  {
    id: "facebook-instagram-contact",
    title: "Facebook and Instagram contact",
    paragraphs: [
      `privacy@cybersol360.com for privacy questions and data requests; support@bellbee.ai for help with a Facebook or Instagram connection.`,
    ],
  },

  {
    id: "changes",
    title: "Changes",
    paragraphs: [
      `We’ll update the date at the top of this page whenever we make material changes, including when we add a new product’s data practices to this policy, and notify registered Bellbee businesses by email at least 30 days beforehand.`,
    ],
  },

  {
    id: "governing-law",
    title: "Governing law",
    paragraphs: [
      `This policy is governed by the laws of Pakistan. Disputes fall under the courts of Lahore, Pakistan. Cybersol360 Ltd is also registered in England and Wales, and UK and EU users may rely on applicable UK and EU data protection law in their dealings with us.`,
    ],
  },

  {
    id: "delete-account",
    title: "Delete your Bellbee account and data",
    paragraphs: [
      `To request deletion of your Bellbee account and associated data, email support@cybersol360.com from the email address registered to your account, with the subject “Bellbee Account Deletion Request.” Once verified, we permanently delete your business profile, staff accounts, customer conversation history, orders, and appointment records. Billing and payment records may be retained for a limited period as required by tax law even after deletion. Requests are processed within 30 days of verification.`,
    ],
  },

  {
    id: "contact",
    title: "Contact",
    paragraphs: [
      `privacy@cybersol360.com (privacy questions), support@cybersol360.com`,
    ],
  },
];

/* ==========================================
   CLICKABLE CONTENT LINKS
   ========================================== */

const EMAIL_PATTERN =
  /([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/gi;

const EMAIL_VALIDATOR =
  /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i;

const CONTENT_LINK_PATTERN =
  /(ico\.org\.uk|“Delete your Bellbee account and data”)/g;

function PolicyParagraph({ text }) {
  const renderContent = (part, index) => {
    if (EMAIL_VALIDATOR.test(part)) {
      return (
        <a
          key={`email-${index}`}
          href={`mailto:${part}`}
        >
          {part}
        </a>
      );
    }

    return part
      .split(CONTENT_LINK_PATTERN)
      .map((segment, segmentIndex) => {
        const key = `${index}-${segmentIndex}`;

        if (segment === "ico.org.uk") {
          return (
            <a
              key={key}
              href="https://ico.org.uk"
              target="_blank"
              rel="noopener noreferrer"
            >
              {segment}
            </a>
          );
        }

        if (
          segment ===
          "“Delete your Bellbee account and data”"
        ) {
          return (
            <Link
              key={key}
              to={`${PRIVACY_PATH}#delete-account`}
            >
              {segment}
            </Link>
          );
        }

        return segment;
      });
  };

  return (
    <p>
      {text.split(EMAIL_PATTERN).map(renderContent)}
    </p>
  );
}

/* ==========================================
   ANIMATED BACKGROUND

   Each blob has its own movement zone.
   Shared with Terms of Service design.
   ========================================== */

function AnimatedBackground() {
  return (
    <div
      className="bbterms-background"
      aria-hidden="true"
    >
      <div className="bbterms-blob-stage">
        <div className="bbterms-blob-zone">
          <div className="bbterms-blob bbterms-blob-yellow" />
        </div>

        <div className="bbterms-blob-zone">
          <div className="bbterms-blob bbterms-blob-coral" />
        </div>

        <div className="bbterms-blob-zone">
          <div className="bbterms-blob bbterms-blob-lavender" />
        </div>
      </div>
    </div>
  );
}

/* ==========================================
   SIDEBAR NAVIGATION
   ========================================== */

function SectionLinks({ activeSection }) {
  const handleSectionClick = (event, id) => {
    if (
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    /*
      When the same section hash is clicked again,
      manually scroll to the section.
    */

    if (window.location.hash === `#${id}`) {
      const target = document.getElementById(id);

      if (!target) {
        return;
      }

      event.preventDefault();

      const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)"
      ).matches;

      target.scrollIntoView({
        behavior: reducedMotion
          ? "instant"
          : "smooth",
        block: "start",
      });
    }
  };

  return (
    <ol className="bbterms-toc-list">
      {sections.map(({ id, title }, index) => {
        const isActive = activeSection === id;

        return (
          <li key={id}>
            <Link
              to={`${PRIVACY_PATH}#${id}`}
              className={
                `bbterms-toc-link${
                  isActive ? " is-active" : ""
                }`
              }
              aria-current={
                isActive ? "location" : undefined
              }
              onClick={(event) =>
                handleSectionClick(event, id)
              }
            >
              <span
                className="bbterms-toc-number"
                aria-hidden="true"
              >
                {String(index + 1).padStart(2, "0")}
              </span>

              <span className="bbterms-toc-title">
                {title}
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

/* ==========================================
   PRIVACY POLICY PAGE
   ========================================== */

export default function PrivacyPolicy() {
  const [activeSection, setActiveSection] =
    useState(sections[0].id);

  const documentRef = useRef(null);
  const desktopTocRef = useRef(null);

  /* ==========================================
     DOCUMENT TITLE
     ========================================== */

  useEffect(() => {
    const previousTitle = document.title;

    document.title = "Privacy Policy | Bellbee";

    return () => {
      document.title = previousTitle;
    };
  }, []);

  /* ==========================================
     SCROLL SPY

     Automatically highlight the currently
     visible Privacy Policy section.
     ========================================== */

  useEffect(() => {
    const policyDocument = documentRef.current;

    if (!policyDocument) {
      return undefined;
    }

    const sectionElements = Array.from(
      policyDocument.querySelectorAll(
        ".bbterms-section"
      )
    );

    if (!sectionElements.length) {
      return undefined;
    }

    let animationFrame = null;

    const updateActiveSection = () => {
      animationFrame = null;

      const scrollMargin =
        parseFloat(
          window.getComputedStyle(
            sectionElements[0]
          ).scrollMarginTop
        ) || 115;

      const activationOffset = scrollMargin + 4;

      let currentSection = sectionElements[0].id;

      for (const section of sectionElements) {
        const rect = section.getBoundingClientRect();

        if (rect.top <= activationOffset) {
          currentSection = section.id;
        } else {
          break;
        }
      }

      /*
        Allow the final section to become active
        when the bottom of the document is reached.
      */

      const lastSection =
        sectionElements[sectionElements.length - 1];

      const lastSectionRect =
        lastSection.getBoundingClientRect();

      const documentRect =
        policyDocument.getBoundingClientRect();

      if (
        documentRect.bottom <= window.innerHeight &&
        lastSectionRect.top < window.innerHeight
      ) {
        currentSection = lastSection.id;
      }

      setActiveSection((previousSection) =>
        previousSection === currentSection
          ? previousSection
          : currentSection
      );
    };

    const scheduleUpdate = () => {
      if (animationFrame !== null) {
        return;
      }

      animationFrame =
        window.requestAnimationFrame(
          updateActiveSection
        );
    };

    updateActiveSection();

    window.addEventListener(
      "scroll",
      scheduleUpdate,
      { passive: true }
    );

    window.addEventListener(
      "resize",
      scheduleUpdate
    );

    window.addEventListener(
      "hashchange",
      scheduleUpdate
    );

    let resizeObserver = null;

    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(
        scheduleUpdate
      );

      resizeObserver.observe(policyDocument);
    }

    return () => {
      window.removeEventListener(
        "scroll",
        scheduleUpdate
      );

      window.removeEventListener(
        "resize",
        scheduleUpdate
      );

      window.removeEventListener(
        "hashchange",
        scheduleUpdate
      );

      resizeObserver?.disconnect();

      if (animationFrame !== null) {
        window.cancelAnimationFrame(
          animationFrame
        );
      }
    };
  }, []);

  /* ==========================================
     AUTOMATIC SIDEBAR SCROLLING
     ========================================== */

  useEffect(() => {
    const sidebar = desktopTocRef.current;

    if (!sidebar || sidebar.clientHeight === 0) {
      return;
    }

    const activeLink = sidebar.querySelector(
      ".bbterms-toc-link.is-active"
    );

    if (!activeLink) {
      return;
    }

    const sidebarRect =
      sidebar.getBoundingClientRect();

    const linkRect =
      activeLink.getBoundingClientRect();

    const spacing = 12;

    const visibleTop =
      sidebarRect.top +
      sidebar.clientTop +
      spacing;

    const visibleBottom =
      sidebarRect.top +
      sidebar.clientTop +
      sidebar.clientHeight -
      spacing;

    let nextScrollTop = sidebar.scrollTop;

    if (linkRect.top < visibleTop) {
      nextScrollTop -=
        visibleTop - linkRect.top;
    } else if (linkRect.bottom > visibleBottom) {
      nextScrollTop +=
        linkRect.bottom - visibleBottom;
    } else {
      return;
    }

    const maximumScrollTop = Math.max(
      0,
      sidebar.scrollHeight -
        sidebar.clientHeight
    );

    nextScrollTop = Math.min(
      maximumScrollTop,
      Math.max(0, nextScrollTop)
    );

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    sidebar.scrollTo({
      top: nextScrollTop,
      behavior: reducedMotion
        ? "instant"
        : "smooth",
    });
  }, [activeSection]);

  const activeTitle =
    sections.find(
      ({ id }) => id === activeSection
    )?.title || sections[0].title;

  /* ==========================================
     PAGE MARKUP
     ========================================== */

  return (
    <>
      <main
        className="bbterms-page bbprivacy-page"
        aria-labelledby="bbprivacy-title"
      >
        <AnimatedBackground />

        {/* Page heading */}

        <header className="bbterms-hero">
          <div className="bbterms-hero-inner">
            <h1 id="bbprivacy-title">
              Privacy <em>Policy.</em>
            </h1>

            <p className="bbterms-date">
              <CalendarDays
                size={17}
                aria-hidden="true"
              />

              <span>Last updated:</span>

              <time dateTime="2026-11-13">
                {LAST_UPDATED}
              </time>
            </p>
          </div>
        </header>

        {/* Main layout */}

        <div className="bbterms-layout">

          {/* Left sidebar */}

          <aside className="bbterms-sidebar">

            {/* Desktop navigation */}

            <nav
              ref={desktopTocRef}
              className=" bbterms-toc bbterms-desktop-toc"
              aria-label="Privacy Policy contents"
            >
              <h2>
                <FileText
                  size={19}
                  aria-hidden="true"
                />

                On this page
              </h2>

              <SectionLinks
                activeSection={activeSection}
              />
            </nav>

            {/* Mobile navigation */}

            <details
              className=" bbterms-toc bbterms-mobile-toc"
            >
              <summary>
                <span
                  className="bbterms-mobile-heading"
                >
                  <FileText
                    size={18}
                    aria-hidden="true"
                  />

                  On this page
                </span>

                <span
                  className="bbterms-mobile-current"
                >
                  {activeTitle}
                </span>
              </summary>

              <nav
                aria-label="Privacy Policy contents"
              >
                <SectionLinks
                  activeSection={activeSection}
                />
              </nav>
            </details>
          </aside>

          {/* Right side Privacy Policy */}

          <article
            ref={documentRef}
            className="bbterms-document"
            aria-label="Privacy Policy"
          >
            {sections.map(
              ({ id, title, paragraphs }, index) => (
                <section
                  key={id}
                  id={id}
                  className="bbterms-section"
                  aria-labelledby={`${id}-heading`}
                >
                  <div
                    className="bbterms-section-heading"
                  >
                    <span
                      className="bbterms-number"
                      aria-hidden="true"
                    >
                      {String(index + 1).padStart(
                        2,
                        "0"
                      )}
                    </span>

                    <h2 id={`${id}-heading`}>
                      {title}
                    </h2>
                  </div>

                  {paragraphs.map(
                    (paragraph, paragraphIndex) => (
                      <PolicyParagraph
                        key={`${id}-${paragraphIndex}`}
                        text={paragraph}
                      />
                    )
                  )}
                </section>
              )
            )}

            {/* Document bottom */}

            <div className="bbterms-bottom">
              <span>
                Bellbee · Cybersol360
              </span>

              <Link to="/contact">
                Contact us

                <ArrowUpRight
                  size={17}
                  aria-hidden="true"
                />
              </Link>
            </div>
          </article>
        </div>
      </main>

      <Footer />
    </>
  );
}