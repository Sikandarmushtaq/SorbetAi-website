import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  CalendarDays,
  FileText,
} from "lucide-react";

import Footer from "../../components/Footer";
import "./TermsOfService.css";

const TERMS_PATH = "/terms-of-service";
const LAST_UPDATED = "13 November 2026";

/* ==========================================
   TERMS OF SERVICE CONTENT
   ========================================== */

const sections = [
  {
    id: "introduction",
    title: "Introduction",
    body: (
      <>
        These Terms are issued by Cybersol360, operating as
        Cybersol360 Ltd (registered in England and Wales,
        United Kingdom) and Cybersol360 (Pakistan), together
        referred to as “Cybersol360,” “we,” “us,” or “our.”
        The precise contracting entity is subject to
        finalisation following legal review, described
        further in the Governing Law section below.
        These Terms govern your use of Bellbee,
        Cybersol360’s customer messaging SaaS product for
        WhatsApp, Facebook Messenger, Instagram and website
        chat, accessible at{" "}
        <a
          href="https://bellbee.ai"
          target="_blank"
          rel="noopener noreferrer"
        >
          bellbee.ai
        </a>{" "}
        and dashboard.bellbee.ai. As Cybersol360 launches
        additional products or services, separate or
        additional terms may apply to those offerings.
      </>
    ),
  },
  {
    id: "definitions",
    title: "Definitions",
    body: (
      <>
        “Bellbee” or “the Service” means the customer
        messaging platform described above. “Business
        Owner” or “you” means anyone who registers for a
        Bellbee account. “End-Customer” means anyone who
        messages a Business Owner through Bellbee’s AI
        assistant. “AI Assistant” means the automated
        assistant that replies on WhatsApp, Facebook
        Messenger, Instagram and website chat, powered by
        Bellbee’s AI engine. “Content” means text, data,
        and materials you upload or configure through
        Bellbee. “AI Tokens” means units of AI processing
        capacity allocated per subscription plan. “WABA”
        means WhatsApp Business Account, which Cybersol360
        manages on your behalf as a Meta Technology
        Provider.
      </>
    ),
  },
  {
    id: "acceptance-of-terms",
    title: "Acceptance of terms",
    body: (
      <>
        by registering for a Bellbee account, you confirm
        you’ve read and agree to these Terms and our
        Privacy Policy at{" "}
        <a
          href="https://cybersol360.com/privacy-policy"
          target="_blank"
          rel="noopener noreferrer"
        >
          cybersol360.com/privacy-policy
        </a>
        , that you’re at least 18, that you have authority
        to bind yourself or the business you represent,
        and that you’ll comply with applicable law,
        Meta’s WhatsApp Business Policy, and relevant data
        protection rules.
      </>
    ),
  },
  {
    id: "account-registration-and-security",
    title: "Account registration and security",
    body: (
      <>
        you agree to provide accurate, current information,
        keep your credentials secure, and take
        responsibility for activity under your account.
        Notify{" "}
        <a href="mailto:support@bellbee.ai">
          support@bellbee.ai
        </a>{" "}
        immediately if you suspect unauthorized access.
        We may suspend or terminate accounts without prior
        notice where immediate action is needed to address
        suspicious activity or a security risk.
      </>
    ),
  },
  {
    id: "description-of-the-service",
    title: "Description of the service",
    body: (
      <>
        Bellbee connects your WhatsApp Business number,
        and if you choose your Facebook Page, Instagram
        professional account and a chat on your website,
        to an AI assistant (via the Meta WhatsApp Business
        API, Meta’s Messenger Platform and Instagram APIs,
        and Evolution API), generates AI replies using a
        large language model based on your configured
        business context, provides a dashboard for managing
        conversations, appointments, orders, and analytics,
        and handles subscription billing and notifications.
        Bellbee is a business communication tool.
        We don’t guarantee AI-generated responses will
        always be accurate or complete, and you’re
        responsible for monitoring them and maintaining
        human oversight of your customer communications.
      </>
    ),
  },
  {
    id: "subscription-plans-and-billing",
    title: "Subscription plans and billing",
    body: (
      <>
        Bellbee offers a free trial and paid monthly plans,
        published at{" "}
        <a
          href="https://bellbee.ai"
          target="_blank"
          rel="noopener noreferrer"
        >
          bellbee.ai
        </a>
        , subject to change with 30 days’ notice.
        Subscriptions renew automatically unless cancelled
        before the renewal date. Token packs are one-time
        add-ons consumed before subscription tokens.
        Card details are handled entirely by our payment
        processor and never stored on Bellbee’s servers.
        By subscribing, you authorize us to charge your
        payment method on each renewal date. A 2-day grace
        period applies after expiry, during which the AI
        assistant keeps working. After that, AI replies
        are suspended until payment succeeds, though your
        dashboard and billing history remain accessible.
        We’ll give at least 30 days’ notice by email before
        any price increase. Continued use after that date
        means you accept the new pricing.
      </>
    ),
  },
  {
    id: "refunds",
    title: "Refunds",
    body: (
      <>
        subscription fees and token purchases are generally
        non-refundable. The one exception is a verified
        technical failure on our own infrastructure that
        makes the core service completely unavailable for
        48 or more continuous hours, excluding issues
        caused by Meta, WhatsApp, other third-party
        providers, or anything outside our reasonable
        control. To request this, email{" "}
        <a href="mailto:support@bellbee.ai">
          support@bellbee.ai
        </a>{" "}
        within 14 days of the failure with your account
        details. Approved refunds are processed within 15
        business days. Token packs are non-refundable once
        any tokens have been used.
      </>
    ),
  },
  {
    id: "acceptable-use",
    title: "Acceptable use",
    body: (
      <>
        you may use Bellbee only for legitimate business
        communication, such as customer service, bookings,
        orders, and FAQs for your own registered business.
        You must not use it to send spam or unsolicited
        bulk messages, distribute illegal, defamatory,
        or fraudulent content, violate Meta’s WhatsApp
        policies, impersonate anyone, phish or deceive,
        collect more end-customer data than necessary,
        run political or mass promotional campaigns outside
        Meta’s rules, resell or white-label the platform
        without our written permission, reverse-engineer
        or decompile our software, or introduce malware.
        Violating this may result in immediate suspension
        without refund, a report to Meta, and possible
        legal action.
      </>
    ),
  },
  {
    id: "content-and-intellectual-property",
    title: "Content and intellectual property",
    body: (
      <>
        you keep ownership of the content you upload or
        configure (business info, listings, FAQs, pricing,
        hours). You grant us a licence to use, store, and
        process it only as needed to run the service for
        you. You’re responsible for the accuracy and
        legality of AI-generated replies sent through your
        account; we don’t warrant their accuracy.
        We may use aggregated, anonymized usage data
        (never identifying any individual business or
        customer) to improve the product and inform new
        features. This right continues even after you
        close your account. Bellbee’s software, AI models,
        dashboard, and branding belong to Cybersol360.
        Nothing here gives you rights to that beyond your
        licence to use the service while subscribed.
      </>
    ),
  },
  {
    id: "whatsapp-and-meta-obligations",
    title: "WhatsApp and Meta obligations",
    body: (
      <>
        your use of Bellbee is subject to Meta’s WhatsApp
        Business Terms and Policy, as updated by Meta from
        time to time. You’re responsible for getting proper
        consent from your customers before messaging them.
        We manage your WABA as a Meta Technology Provider,
        but Meta can independently suspend or revoke WABA
        access for policy violations, separate from your
        standing with us. You must disclose to your
        customers that AI automation is in use, and give
        them a way to reach a human at any time.
      </>
    ),
  },
  {
    id: "enforcement-and-termination",
    title: "Enforcement and termination",
    body: (
      <>
        serious violations (spam, illegal content, fraud,
        security breaches, anything risking our BSP
        status) can result in immediate suspension, with
        a 30-day window to retrieve your data before
        permanent deletion. Minor violations (inaccurate
        business info, small policy breaches) get a warning
        and a 7-day window to fix the issue before
        suspension, and a further 14 days before permanent
        termination. We may also terminate any account
        with 30 days’ notice absent any violation, for
        example due to a platform restructuring.
      </>
    ),
  },
  {
    id: "your-right-to-cancel",
    title: "Your right to cancel",
    body: (
      <>
        cancel any time via the dashboard or by emailing{" "}
        <a href="mailto:support@bellbee.ai">
          support@bellbee.ai
        </a>
        . AI functionality ends at the close of your
        current billing period. Your data is kept 30 days
        for export, then deleted (payment records are kept
        6 years as required by law). No refund is given
        for the unused part of a billing period.
      </>
    ),
  },
  {
    id: "dispute-requirements-and-bad-faith-claims",
    title: "Dispute requirements and bad-faith claims",
    body: (
      <>
        any claim or demand against Cybersol360 must be
        submitted in writing to{" "}
        <a href="mailto:privacy@cybersol360.com">
          privacy@cybersol360.com
        </a>{" "}
        or{" "}
        <a href="mailto:support@bellbee.ai">
          support@bellbee.ai
        </a>
        , with reasonably sufficient detail and evidence
        to substantiate the claim, before any legal action
        is initiated. Vague, anonymous, or unsubstantiated
        threats of legal action do not constitute a valid
        notice under these Terms and impose no obligation
        on Cybersol360 to respond or settle. Cybersol360
        reserves the right to pursue all available legal
        remedies, including recovery of legal costs,
        against any party who makes a claim, demand,
        or public statement against Cybersol360 that is
        knowingly false, made in bad faith, or intended
        to extract payment or other benefit without a
        genuine legal basis.
      </>
    ),
  },
  {
    id: "limitation-of-liability",
    title: "Limitation of liability",
    body: (
      <>
        this is the legally important part, so please
        read it. Bellbee is provided “as is” and
        “as available,” with no warranty of accuracy,
        reliability, or fitness for a particular purpose.
        We are not liable for indirect, incidental, or
        consequential damages, including lost profits,
        revenue, data, or business opportunities.
        We’re not responsible for failures caused by Meta,
        WhatsApp, our AI provider, our payment processor,
        our hosting provider, or other third parties
        outside our control. Our total liability for any
        claim is capped at the fees you paid us in the
        3 months before the claim arose. We are not
        responsible for the accuracy of AI-generated
        replies. You are solely responsible for monitoring
        what your account sends.
      </>
    ),
  },
  {
    id: "indemnification",
    title: "Indemnification",
    body: (
      <>
        you agree to indemnify and hold Cybersol360
        harmless from claims, damages, or expenses
        (including legal fees) arising from your breach
        of these Terms, your violation of Meta’s policies
        or any law, content you upload that infringes
        someone else’s rights, any claim from an
        end-customer related to your use of Bellbee
        (including AI responses or data handling), or
        your failure to get proper consent from your
        customers.
      </>
    ),
  },
  {
    id: "disclaimer-of-warranties",
    title: "Disclaimer of warranties",
    body: (
      <>
        Cybersol360 disclaims all warranties of any kind,
        express or implied, including that Bellbee will
        be uninterrupted, error-free, secure, or that
        AI-generated content will be accurate.
      </>
    ),
  },
  {
    id: "changes",
    title: "Changes",
    body: (
      <>
        we’ll give at least 30 days’ notice by email before
        material changes to these Terms or to pricing
        take effect. Emergency changes needed for security,
        legal compliance, or a Meta policy change may
        take effect immediately, with notice given as soon
        as practical. Continued use after a change takes
        effect means you accept it. If you don’t, you can
        cancel per the section above.
      </>
    ),
  },
  {
    id: "governing-law-and-corporate-structure",
    title: "Governing law and corporate structure",
    body: (
      <>
        these Terms are governed by the laws of Pakistan.
        Disputes go through 30 days of good-faith
        negotiation first, then the exclusive jurisdiction
        of the courts of Lahore, Pakistan. Cybersol360
        operates as two entities, Cybersol360 Ltd (UK)
        and Cybersol360 (Pakistan), and the precise
        contracting entity and IP structure between them
        is subject to finalisation following legal review.
        Until then, all obligations here apply to
        Cybersol360 as a whole.
      </>
    ),
  },
  {
    id: "general",
    title: "General",
    body: (
      <>
        these Terms, together with our Privacy Policy and
        any plan-specific order forms, are the entire
        agreement between you and Cybersol360 about
        Bellbee. If any part of these Terms is found
        unenforceable, the rest still applies. Not
        enforcing a provision once doesn’t waive our
        right to enforce it later. You can’t assign your
        rights under these Terms without our written
        consent. We may assign them as part of a merger
        or sale. We’re not liable for delays caused by
        circumstances beyond our reasonable control
        (natural disasters, government action, Meta
        outages, internet infrastructure failures).
        These Terms are written in English, and the
        English version controls if translated versions
        conflict.
      </>
    ),
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <>
        <a href="mailto:support@bellbee.ai">
          support@bellbee.ai
        </a>{" "}
        (general support),{" "}
        <a href="mailto:privacy@cybersol360.com">
          privacy@cybersol360.com
        </a>{" "}
        (privacy and data requests, and legal notices,
        subject line “LEGAL NOTICE” for the latter)
      </>
    ),
  },
];

/* ==========================================
   ANIMATED BACKGROUND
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
   TABLE OF CONTENTS LINKS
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
      React Router handles navigation to new hashes.

      If the same hash is clicked again, manually scroll
      because the URL has not changed.
    */

    if (window.location.hash === `#${id}`) {
      const target = document.getElementById(id);

      if (target) {
        event.preventDefault();

        const reducedMotion = window.matchMedia(
          "(prefers-reduced-motion: reduce)"
        ).matches;

        target.scrollIntoView({
          behavior: reducedMotion ? "instant" : "smooth",
          block: "start",
        });
      }
    }
  };

  return (
    <ol className="bbterms-toc-list">
      {sections.map(({ id, title }, index) => {
        const isActive = activeSection === id;

        return (
          <li key={id}>
            <Link
              to={`${TERMS_PATH}#${id}`}
              className={`bbterms-toc-link${
                isActive ? " is-active" : ""
              }`}
              data-section-id={id}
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
   TERMS OF SERVICE PAGE
   ========================================== */

export default function TermsOfService() {
  const [activeSection, setActiveSection] = useState(
    sections[0].id
  );

  const documentRef = useRef(null);
  const desktopTocRef = useRef(null);

  /* ==========================================
     SCROLL SPY

     Detect the current visible legal section
     and highlight its corresponding sidebar tab.
     ========================================== */

  useEffect(() => {
    const termsDocument = documentRef.current;

    if (!termsDocument) {
      return undefined;
    }

    const sectionElements = Array.from(
      termsDocument.querySelectorAll(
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
        Ensure the final section becomes active,
        even when there is insufficient space for it
        to reach the normal activation position.
      */

      const lastSection =
        sectionElements[sectionElements.length - 1];

      const lastSectionRect =
        lastSection.getBoundingClientRect();

      const documentRect =
        termsDocument.getBoundingClientRect();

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

      animationFrame = window.requestAnimationFrame(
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

    /*
      Recalculate when font loading or responsive
      layout changes affect section dimensions.
    */

    let resizeObserver = null;

    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(
        scheduleUpdate
      );

      resizeObserver.observe(termsDocument);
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
        window.cancelAnimationFrame(animationFrame);
      }
    };
  }, []);

  /* ==========================================
     AUTOMATIC SIDEBAR SCROLLING

     Only scroll the sidebar container.
     Never scroll the entire page from this effect.
     ========================================== */

  useEffect(() => {
    const sidebar = desktopTocRef.current;

    if (
      !sidebar ||
      sidebar.clientHeight === 0
    ) {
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
      nextScrollTop -= visibleTop - linkRect.top;
    } else if (linkRect.bottom > visibleBottom) {
      nextScrollTop +=
        linkRect.bottom - visibleBottom;
    } else {
      return;
    }

    const maximumScrollTop = Math.max(
      0,
      sidebar.scrollHeight - sidebar.clientHeight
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
      behavior: reducedMotion ? "instant" : "smooth",
    });
  }, [activeSection]);

  const activeTitle =
    sections.find(
      (section) => section.id === activeSection
    )?.title || sections[0].title;

  /* ==========================================
     PAGE MARKUP
     ========================================== */

  return (
    <>
      <main
        className="bbterms-page"
        aria-labelledby="bbterms-title"
      >
        <AnimatedBackground />

        {/* Compact page heading */}

        <header className="bbterms-hero">
          <div className="bbterms-hero-inner">
            <h1 id="bbterms-title">
              Terms of <em>Service.</em>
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

        {/* Main document layout */}

        <div className="bbterms-layout">

          {/* Left sidebar */}

          <aside className="bbterms-sidebar">

            {/* Desktop table of contents */}

            <nav
              ref={desktopTocRef}
              className="bbterms-toc bbterms-desktop-toc"
              aria-label="Terms of Service contents"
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

            {/* Mobile table of contents */}

            <details
              className="bbterms-toc bbterms-mobile-toc"
            >
              <summary>
                <span className="bbterms-mobile-heading">
                  <FileText
                    size={18}
                    aria-hidden="true"
                  />

                  On this page
                </span>

                <span className="bbterms-mobile-current">
                  {activeTitle}
                </span>
              </summary>

              <nav
                aria-label="Terms of Service contents"
              >
                <SectionLinks
                  activeSection={activeSection}
                />
              </nav>
            </details>
          </aside>

          {/* Right side legal document */}

          <article
            ref={documentRef}
            className="bbterms-document"
            aria-label="Terms of Service"
          >
            {sections.map(
              ({ id, title, body }, index) => (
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

                  <p>{body}</p>
                </section>
              )
            )}

            {/* Document footer */}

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