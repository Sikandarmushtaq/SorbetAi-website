/* Bellbee widget UI. Demo transport is isolated; no real AI or API calls. */
(function () {
  "use strict";

  function startWidget() {
    const $ = (id) => document.getElementById(id);
    const requiredIds = ["panel", "launcher", "close", "minimize", "reset",
      "scroll", "messages", "send", "message", "quick", "error", "typing",
      "composer", "businessName", "replyTime", "welcomeCopy", "mode",
      "avatar", "launcherMark", "visitorForm", "visitorName", "visitorEmail",
      "visitorPhone", "nameError", "emailError", "phoneError", "startChat", "visitorNote", "chatFooter"];
    const missingIds = requiredIds.filter((id) => !$(id));
    if (missingIds.length) {
      console.error("Bellbee widget: missing HTML elements:", missingIds.join(", "));
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const key = params.get("key") || "";
    document.body.classList.toggle("standalone", window.parent === window);
    const demo = params.get("demo") === "true" && !!key;
    let parentOrigin = "";
    try {
      const origin = new URL(params.get("parent_origin") || "");
      if (/^https?:$/.test(origin.protocol)) parentOrigin = origin.origin;
    } catch {
      /* standalone preview */
    }
    const safeText = (value, fallback, max = 250) =>
      typeof value === "string" && value.trim()
        ? value.trim().slice(0, max)
        : fallback;
    function safeUrl(value) {
      try {
        if (typeof value !== "string" || !value.trim()) return "";
        const u = new URL(value);
        return u.protocol === "https:" ||
          (u.protocol === "http:" &&
            ["localhost", "127.0.0.1"].includes(u.hostname))
          ? u.href
          : "";
      } catch {
        return "";
      }
    }
    function parseQuickReplies(raw) {
      try {
        const result = JSON.parse(raw || "null");
        if (Array.isArray(result)) return result;
      } catch {
        /* use defaults */
      }
      return [
        "Show products",
        "What services do you offer?",
        "How can I contact you?",
      ];
    }
    // Replace these two methods with the authenticated public widget/session transport when available.
    // Never place business access tokens or OpenAI credentials in this file.
    const transport = {
      async loadConfig() {
        if (!demo)
          return {
            enabled: false,
            business_name: "Bellbee Assistant",
            greeting: "This chat is not connected yet.",
            expected_reply_time: "Unavailable",
            quick_replies: [],
          };
        return {
          enabled: true,
          business_name: params.get("businessName"),
          greeting: params.get("greeting"),
          expected_reply_time: params.get("replyTime"),
          brand_color: params.get("brandColor"),
          icon_url: params.get("iconUrl"),
          position: params.get("position"),
          quick_replies: parseQuickReplies(params.get("quickReplies")),
        };
      },
      async sendMessage({ text, context }) {
        if (!demo) throw new Error("Live chat is not connected yet.");
        await new Promise((resolve) => setTimeout(resolve, 650));
        return demoReply(text, context);
      },
    };
    const sampleSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240"><rect width="320" height="240" fill="#e7e1d6"/><ellipse cx="160" cy="218" rx="91" ry="8" fill="#10372a" opacity=".13"/><path d="M125 66Q132 22 160 23Q188 22 195 66L224 80L257 160L224 175L210 140L211 211H109L110 140L96 175L63 160L96 80Z" fill="#22332f" stroke="#13221e" stroke-width="3" stroke-linejoin="round"/><path d="M125 66Q160 109 195 66Q183 37 160 39Q137 37 125 66Z" fill="#42544d"/><path d="M130 67L143 106M190 67L177 106M128 170Q160 154 192 170L196 193H124Z" fill="none" stroke="#84938a" stroke-width="2"/><path d="M109 205H211" stroke="#84938a" stroke-width="2"/><text x="160" y="14" text-anchor="middle" font-size="9" font-family="sans-serif" fill="#38584c">DEMO ILLUSTRATION</text></svg>';
    const sampleProduct = {
      name: "Black Hoodie",
      price: "PKR 4,999",
      description: "Sample catalogue item — not a live product.",
      demoImage:
        "data:image/svg+xml;charset=utf-8," + encodeURIComponent(sampleSvg),
    };
    function demoReply(text, context) {
      const t = text.toLowerCase();
      if (
        /\b(order|buy|book|booking|appointment|cancel|reschedule)\b|mangwana|khareed|اپائنٹمنٹ/.test(
          t,
        )
      )
        return {
          text: "This website demo provides information only. No order or appointment has been created. Live buying and booking can be routed to the business’s supported contact channel after integration.",
        };
      if (
        /\b(photo|picture|pic|image|hoodie|products?|catalogue|catalog|stock|price)\b|tasveer|qeemat/.test(
          t,
        )
      ) {
        if (
          /\b(shoes|jacket|trousers|shirt|jeans)\b/.test(t) &&
          !t.includes("hoodie")
        )
          return {
            text: "That item is not in the sample catalogue. Try asking for the Black Hoodie.",
          };
        return {
          text: "Here is our sample Black Hoodie. The picture and price below are demo content; the live widget will use the business’s own catalogue.",
          products: [sampleProduct],
          context: "hoodie",
        };
      }
      if (/\b(service|services|duration|consultation|haircut)\b/.test(t))
        return {
          text: "Sample service: Consultation — 30 minutes, PKR 1,500. Live services and pricing will be loaded from the business dashboard.",
        };
      if (/contact|support|phone|number|whatsapp|email|human/.test(t))
        return {
          text: "Contact information will come from the connected business profile. No live contact details are configured in this demo.",
        };
      if (/^(hi|hello|hey|salam|assalam)/.test(t))
        return {
          text: "Hello! Try asking about products, a product photo, or services.",
        };
      if (context === "hoodie" && /\b(it|this|that)\b/.test(t))
        return {
          text: "You were viewing the sample Black Hoodie (PKR 4,999). Live stock and other details are not connected.",
        };
      return {
        text: "This is a local demo, not a live AI answer. Try “Show products”, “Send hoodie picture”, or “What services do you offer?”.",
      };
    }
    let config = normalizeConfig({}),
      opened = false,
      busy = false,
      context = "",
      generation = 0;
    let visitor = null;
    let ready = false;
    function normalizeConfig(raw) {
      const color = /^#[0-9a-f]{6}$/i.test(raw.brand_color || "")
        ? raw.brand_color
        : "#ff7a59";
      return {
        enabled: raw.enabled === true,
        business_name: safeText(raw.business_name, "Bellbee Assistant", 60),
        greeting: safeText(raw.greeting, "How can we help you today?"),
        expected_reply_time: safeText(
          raw.expected_reply_time,
          "Website chat",
          70,
        ),
        brand_color: color,
        icon_url: safeUrl(raw.icon_url),
        position: raw.position === "left" ? "left" : "right",
        quick_replies: Array.isArray(raw.quick_replies)
          ? raw.quick_replies
              .map((v) =>
                safeText(
                  typeof v === "string" ? v : (v && (v.text || v.label)),
                  "",
                  100,
                ),
              )
              .filter(Boolean)
              .slice(0, 6)
          : [],
      };
    }
    function ink(color) {
      const rgb = color
        .slice(1)
        .match(/../g)
        .map((v) => parseInt(v, 16) / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      const luminance = rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
      return luminance > 0.179 ? "#000000" : "#ffffff";
    }
    function addIcon(target, url) {
      if (!url) return;
      const image = new Image();
      image.alt = "";
      image.referrerPolicy = "no-referrer";
      image.onload = () => target.replaceChildren(image);
      image.src = url;
    }
    function sendSize() {
      if (window.parent !== window && parentOrigin)
        window.parent.postMessage(
          {
            namespace: "bellbee-widget-v1",
            type: "resize",
            open: opened,
            position: config.position || "right",
          },
          parentOrigin,
        );
    }
    function showStage() {
      const started = visitor !== null;
      $("visitorForm").hidden = started;
      $("scroll").hidden = !started;
      $("chatFooter").hidden = !started;
      $("reset").hidden = !started;
      $("startChat").disabled = !ready || !config.enabled;
    }
    function fieldError(id, errorId, text) {
      $(errorId).textContent = text;
      $(errorId).hidden = !text;
      $(id).setAttribute("aria-invalid", String(Boolean(text)));
    }
    function validateVisitor() {
      const name = $("visitorName").value.trim();
      const email = $("visitorEmail").value.trim();
      const phone = $("visitorPhone").value.trim();
      const digits = phone.replace(/\D/g, "");
      const nameError = name.length < 2 ? "Enter your full name." : "";
      const emailError = !email || !$("visitorEmail").validity.valid || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? "Enter a valid email address." : "";
      const phoneError = !/^\+?[\d\s().-]+$/.test(phone) || digits.length < 7 || digits.length > 15 ? "Enter a valid phone number, including your country code if applicable." : "";
      fieldError("visitorName", "nameError", nameError);
      fieldError("visitorEmail", "emailError", emailError);
      fieldError("visitorPhone", "phoneError", phoneError);
      if (nameError || emailError || phoneError) {
        $(nameError ? "visitorName" : emailError ? "visitorEmail" : "visitorPhone").focus();
        return null;
      }
      return { name, email, phone: (phone.startsWith("+") ? "+" : "") + digits };
    }
    $("visitorForm").addEventListener("submit", function (event) {
      event.preventDefault();
      if (!ready || !config.enabled || visitor) return;
      const details = validateVisitor();
      if (!details) return;
      // Local demo only. Future public session API will accept these fields after privacy notice.
      visitor = details;
      showStage();
      resetChat();
      $("message").focus({ preventScroll: true });
    });
    [["visitorName", "nameError"], ["visitorEmail", "emailError"], ["visitorPhone", "phoneError"]].forEach(function (pair) {
      $(pair[0]).addEventListener("input", function () { fieldError(pair[0], pair[1], ""); });
    });
    function setOpen(value) {
      opened = value;
      $("panel").hidden = !opened;
      $("launcher").hidden = opened;
      $("launcher").setAttribute("aria-expanded", String(opened));
      sendSize();
      if (opened) {
        showStage();
        if (visitor) scrollBottom();
        $("close").focus({ preventScroll: true });
      } else $("launcher").focus({ preventScroll: true });
    }
    window.addEventListener("message", (event) => {
      if (
        event.source !== window.parent ||
        event.origin !== parentOrigin ||
        !event.data ||
        event.data.namespace !== "bellbee-widget-v1"
      )
        return;
      if (
        event.data.type === "viewport" &&
        typeof event.data.mobile === "boolean"
      )
        document.body.classList.toggle("mobile", event.data.mobile);
    });
    function scrollBottom() {
      const el = $("scroll");
      el.scrollTop = el.scrollHeight;
    }
    function addMessage(role, text) {
      const wrapper = document.createElement("div");
      wrapper.className = "message " + role;
      const bubble = document.createElement("div");
      bubble.className = "bubble";
      bubble.textContent = text;
      const time = document.createElement("span");
      time.className = "message-time";
      time.textContent = new Intl.DateTimeFormat(undefined, {
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date());
      wrapper.append(bubble, time);
      $("messages").append(wrapper);
      scrollBottom();
      return wrapper;
    }
    function addProduct(wrapper, product) {
      if (!product || typeof product !== "object") return;
      const card = document.createElement("article");
      card.className = "product";
      const imgUrl =
        demo && product === sampleProduct
          ? product.demoImage
          : safeUrl(product.image_url || product.url);
      if (imgUrl) {
        const image = new Image();
        image.alt = safeText(product.name, "Product picture", 100);
        image.loading = "lazy";
        image.referrerPolicy = "no-referrer";
        image.addEventListener("error", () => {
          image.remove();
          const fallback = document.createElement("p");
          fallback.className = "product-label";
          fallback.textContent = "Picture unavailable";
          card.prepend(fallback);
        });
        image.src = imgUrl;
        card.append(image);
      }
      const info = document.createElement("div");
      info.className = "product-info";
      const label = document.createElement("span");
      label.className = "product-label";
      label.textContent = demo ? "Sample product" : "Product";
      const name = document.createElement("strong");
      name.textContent = safeText(product.name, "Product", 100);
      info.append(label, name);
      if (typeof product.price === "string" && product.price) {
        const price = document.createElement("strong");
        price.textContent = product.price.slice(0, 80);
        info.append(price);
      }
      if (product.description) {
        const p = document.createElement("p");
        p.textContent = safeText(product.description, "");
        info.append(p);
      }
      const linkUrl = safeUrl(product.product_link);
      if (linkUrl) {
        const link = document.createElement("a");
        link.href = linkUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.className = "product-link";
        link.textContent = "View product";
        info.append(link);
      }
      card.append(info);
      wrapper.insertBefore(card, wrapper.lastChild);
      scrollBottom();
    }
    function updateComposer() {
      $("send").disabled = busy || !config.enabled || !visitor || !$("message").value.trim();
      $("message").disabled = !config.enabled || !visitor;
      $("message").style.height = "auto";
      $("message").style.height = Math.min(96, $("message").scrollHeight) + "px";
      $("quick")
        .querySelectorAll("button")
        .forEach((b) => {
          b.disabled = busy || !config.enabled || !visitor;
        });
    }
    function showError(text) {
      $("error").textContent = text;
      $("error").hidden = !text;
    }
    async function submit(text) {
      text = typeof text === "string" ? text.trim().slice(0, 1000) : "";
      if (!text || busy || !config.enabled || !visitor) return;
      const current = generation;
      busy = true;
      showError("");
      $("message").value = "";
      $("quick").hidden = true;
      addMessage("user", text);
      $("typing").hidden = false;
      updateComposer();
      scrollBottom();
      try {
        const reply = await transport.sendMessage({ text, context, key });
        if (current !== generation) return;
        const wrapper = addMessage(
          "assistant",
          safeText(reply.text, "No reply available.", 3000),
        );
        if (Array.isArray(reply.products))
          reply.products.slice(0, 6).forEach((p) => addProduct(wrapper, p));
        context = reply.context || context;
      } catch {
        if (current === generation) {
          showError("Message could not be processed. Please try again.");
          $("message").value = text;
        }
      } finally {
        if (current === generation) {
          busy = false;
          $("typing").hidden = true;
          updateComposer();
          scrollBottom();
        }
      }
    }
    function resetChat() {
      generation++;
      busy = false;
      context = "";
      $("messages").replaceChildren();
      $("quick").replaceChildren();
      $("message").value = "";
      $("typing").hidden = true;
      showError("");
      addMessage("assistant", config.greeting);
      for (const reply of config.quick_replies) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = reply;
        b.addEventListener("click", () => submit(reply));
        $("quick").append(b);
      }
      $("quick").hidden = !config.quick_replies.length;
      updateComposer();
      scrollBottom();
    }
    $("launcher").addEventListener("click", () => setOpen(true));
    $("close").addEventListener("click", () => setOpen(false));
    $("minimize").addEventListener("click", () => setOpen(false));
    $("reset").addEventListener("click", () => {
      if (
        !busy &&
        window.confirm("Start a new chat and clear this local conversation?")
      )
        resetChat();
    });
    $("message").addEventListener("input", updateComposer);
    $("message").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        submit($("message").value);
      }
    });
    $("composer").addEventListener("submit", (e) => {
      e.preventDefault();
      submit($("message").value);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && opened) setOpen(false);
    });
    async function initialize() {
      try {
        config = normalizeConfig(await transport.loadConfig());
      } catch {
        config = normalizeConfig({
          enabled: false,
          greeting: "This chat is currently unavailable.",
        });
      }
      document.documentElement.style.setProperty("--brand", config.brand_color);
      document.documentElement.style.setProperty(
        "--brand-ink",
        ink(config.brand_color),
      );
      $("businessName").textContent = config.business_name;
      $("replyTime").textContent = config.expected_reply_time;
      $("welcomeCopy").textContent = config.greeting;
      $("mode").textContent = demo
        ? "Demo mode · Sample replies only"
        : "Live chat not connected";
      document.body.dataset.side = config.position;
      $("launcherMark").textContent = config.business_name.charAt(0).toUpperCase() || "S";
      $("visitorNote").textContent = demo
        ? "Demo only. Use sample contact details; nothing is sent to a server."
        : "Chat is not connected. Please do not enter your contact information yet.";
      ["visitorName", "visitorEmail", "visitorPhone"].forEach(function (id) {
        $(id).disabled = !config.enabled;
      });
      ready = true;
      showStage();
      addIcon($("avatar"), config.icon_url);
      addIcon($("launcherMark"), config.icon_url);
      resetChat();
      sendSize();
    }
    initialize();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startWidget, { once: true });
  } else {
    startWidget();
  }
})();
