import {
  getAnalyticsConsent,
  saveAnalyticsConsent,
  getGoogleAdsConsent,
  getAdvertisingConsent,
  getMetaConsent,
  saveGoogleAdsConsent,
  saveMetaConsent,
  saveAdvertisingConsent,
} from "@/lib/consent";

// Keep the full privacy settings in the footer. The home page previously
// required visitors to find that link before they could make any choice.
export function offerVisitChoice() {
  if (
    !document.querySelector("[data-production-open-consent]") ||
    getAnalyticsConsent() !== null ||
    document.querySelector("[data-visit-choice]")
  )
    return;
  const lang = document.documentElement.lang.toLowerCase();
  const [message, no, yes] = lang.startsWith("es")
    ? [
        "¿Permites que Google Analytics y Microsoft Clarity midan las visitas?",
        "No",
        "Sí",
      ]
    : lang.startsWith("zh")
      ? [
          "允许 Google Analytics 和 Microsoft Clarity 统计访问情况吗？",
          "拒绝",
          "允许",
        ]
      : [
          "Allow Google Analytics and Microsoft Clarity to measure visits?",
          "No",
          "Yes",
        ];
  const host = document.createElement("aside");
  host.dataset.visitChoice = "";
  host.setAttribute("aria-label", "Optional visit analytics");
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>
    :host {position:fixed;bottom:calc(env(safe-area-inset-bottom,0px) + 12px);left:50%;transform:translateX(-50%);z-index:40;max-width:calc(100vw - 24px);width:max-content}
    section {display:flex;align-items:center;justify-content:center;gap:8px;padding:8px 10px 8px 16px;background:#12141a;color:white;border:1px solid #454751;border-radius:20px;font:16px/1.3 Barlow,system-ui,sans-serif;box-shadow:0 4px 20px #0004}
    button {background:#272a31;color:white;font:inherit;min-width:58px;min-height:44px;border-radius:16px;border:1px solid #656770;cursor:pointer}
    button:focus-visible {outline:3px solid #60a5fa}
    button:hover {background:#3a404b}
    @media(max-width:540px){section{display:grid;grid-template-columns:1fr 1fr;text-align:center;padding:10px}span{grid-column:span 2}}
    @media(max-height:350px){:host{display:none}}
  </style><section><span>${message}</span><button type="button">${no}</button><button type="button">${yes}</button></section>`;
  const remove = () => {
    window.removeEventListener("lf:open-consent", remove);
    document.removeEventListener("click", preferences, true);
    host.remove();
  };
  function preferences(event: Event) {
    if (
      event.target instanceof Element &&
      event.target.closest("[data-production-open-consent]")
    )
      remove();
  }
  root.querySelectorAll("button").forEach((button, i) =>
    button.addEventListener("click", () => {
      remove();
      if (getGoogleAdsConsent() === null) saveGoogleAdsConsent("denied");
      if (getAdvertisingConsent() === null) saveAdvertisingConsent("denied");
      if (getMetaConsent() === null) saveMetaConsent("denied");
      saveAnalyticsConsent(i === 1 ? "granted" : "denied");
    }),
  );
  document.addEventListener("click", preferences, true);
  window.addEventListener("lf:open-consent", remove);
  document.body.append(host);
}
