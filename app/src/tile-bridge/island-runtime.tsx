import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { BrowserRouter } from "react-router-dom";
import type { ComponentType, MouseEvent } from "react";
import SiteNotices from "@/components/SiteNotices";
import "./tile-bridge.css";

type IslandKind = "tech-audit" | "contact" | "thanks" | "website-check";
type IslandModule = { default: ComponentType<{ idPrefix?: string }> };

const pageImporters: Record<IslandKind, () => Promise<IslandModule>> = {
  "tech-audit": () => import("@/pages/TechAudit").then(({ TechAudit }) => ({ default: TechAudit })),
  contact: () => import("@/pages/Contact"),
  thanks: () => import("@/pages/Thanks"),
  "website-check": () => import("@/pages/WebsiteCheck"),
};

const roots = new WeakMap<HTMLElement, Root>();
let noticesRoot: Root | undefined;
let noticesDialog: HTMLDialogElement | undefined;
let consentVisibilityListenerInstalled = false;

/**
 * A static inquiry is the reliable first implementation of the contact path.
 * Its island must never replace a form while a visitor is using it, including
 * browser autofill that has not dispatched an input event yet.
 */
function nativeInquiryIsEngaged(host: HTMLElement) {
  const form = host.querySelector<HTMLFormElement>("form.static-inquiry");
  if (!form) return false;

  const active = document.activeElement;
  if (active instanceof HTMLElement && form.contains(active)) return true;

  return Array.from(form.elements).some((control) => {
    if (!(control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement || control instanceof HTMLSelectElement)) return false;
    if (control instanceof HTMLInputElement && control.type === "hidden") return false;
    const style = window.getComputedStyle(control);
    if (style.display === "none" || style.visibility === "hidden") return false;
    if (control instanceof HTMLInputElement) {
      return control.type === "checkbox" || control.type === "radio"
        ? control.checked !== control.defaultChecked
        : control.value !== control.defaultValue;
    }
    if (control instanceof HTMLTextAreaElement) return control.value !== control.defaultValue;
    return Array.from(control.options).some((option) => option.selected !== option.defaultSelected);
  });
}

/**
 * Existing pages use react-router Link for their own application shell. Tile
 * pages are static documents, so same-origin links need a normal document
 * navigation instead of silently changing BrowserRouter state in this island.
 */
function preserveDocumentNavigation(event: MouseEvent<HTMLElement>) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const target = event.target instanceof Element
    ? event.target.closest<HTMLAnchorElement>("a[href]")
    : null;
  if (!target || target.target || target.hasAttribute("download")) return;
  const href = target.getAttribute("href") ?? "";
  if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:") || href.startsWith("sms:")) return;

  try {
    const destination = new URL(target.href, window.location.origin);
    if (destination.origin !== window.location.origin) return;
    if (destination.pathname === window.location.pathname && destination.search === window.location.search && destination.hash) return;
    event.preventDefault();
    window.location.assign(destination.href);
  } catch {
    // Let the browser handle an unusual but valid href.
  }
}

export async function mountProductionIsland(host: HTMLElement, kind: IslandKind) {
  if (roots.has(host)) return;
  const { default: Page } = await pageImporters[kind]();
  // This second guard is intentionally after the dynamic import. A visitor can
  // focus, type, or accept browser autofill while the route chunk is loading.
  if (kind === "tech-audit" && nativeInquiryIsEngaged(host)) {
    host.dataset.productionIslandMode = "native-inquiry";
    return;
  }
  const root = createRoot(host);
  roots.set(host, root);
  host.dataset.productionIslandMode = "enhanced";
  // A standalone market page can also keep its detail-title behind the
  // reader. Prefix the inquiry whenever a background title exists, so its
  // region label and fragment links resolve inside the active dialog.
  const duplicateTitleInReader = kind === "tech-audit"
    && Boolean(host.closest("#detail"))
    && [...document.querySelectorAll<HTMLElement>('[id="detail-title"]')]
      .some(candidate => !host.contains(candidate));
  const idPrefix = duplicateTitleInReader ? "reader-" : "";
  const application = (
    <BrowserRouter>
      <div className={`production-island production-island--${kind}`} onClickCapture={preserveDocumentNavigation}>
        <Page idPrefix={idPrefix} />
      </div>
    </BrowserRouter>
  );
  // The inquiry handoff must be one uninterrupted task: after the native
  // guard has found an untouched form, commit replacement before the next
  // input event can arrive. Other islands retain React's normal scheduling.
  if (kind === "tech-audit") flushSync(() => root.render(application));
  else root.render(application);
  // The page's "Skip to content" link targets #detail-title, which lived in
  // the static fallback this island just replaced. Keep the skip link working
  // by making the island itself the target when nothing else carries the id.
  window.requestAnimationFrame(() => {
    if (!document.getElementById("detail-title") && host.isConnected) {
      host.id = "detail-title";
      host.tabIndex = -1;
    }
  });
  if (!host.closest("#detail")) revealIslandHashTarget(host);
}

/**
 * The browser resolves a page's #fragment against the static fallback, before
 * the island exists. A stable link such as /website-check/#website-check-url
 * targets a field the island renders, so finish that jump once it mounts and
 * put the cursor in a targeted form control (the app router's behavior).
 */
function revealIslandHashTarget(host: HTMLElement) {
  let targetId: string;
  try {
    targetId = decodeURIComponent(window.location.hash.slice(1));
  } catch {
    targetId = window.location.hash.slice(1);
  }
  if (!targetId) return;
  let attempts = 0;
  const reveal = () => {
    const target = document.getElementById(targetId);
    if (!target || !host.contains(target)) {
      attempts += 1;
      if (attempts < 16 && host.isConnected) window.setTimeout(reveal, 80);
      return;
    }
    target.scrollIntoView({ block: "start", behavior: "auto" });
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
      target.focus({ preventScroll: true });
    }
  };
  window.requestAnimationFrame(reveal);
}

export async function openConsentNotices() {
  if (!noticesDialog) {
    noticesDialog = document.createElement("dialog");
    noticesDialog.className = "production-island production-island--consent";
    noticesDialog.dataset.productionConsent = "mounted";
    document.body.append(noticesDialog);
    noticesRoot = createRoot(noticesDialog);
    if (!consentVisibilityListenerInstalled) {
      consentVisibilityListenerInstalled = true;
      window.addEventListener("lf:consent-visibility", (event) => {
        const visible = (event as CustomEvent<{ visible?: unknown }>).detail?.visible;
        if (visible === false && noticesDialog?.open) noticesDialog.close();
      });
    }
  }
  noticesRoot?.render(
    <BrowserRouter>
      <SiteNotices />
    </BrowserRouter>,
  );
  // Let a just-saved SiteNotices effect finish reporting its closed state
  // before reopening the native dialog. Otherwise that stale report can close
  // a dialog opened by a subsequent privacy-control click.
  await new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
  });
  if (!noticesDialog.open) noticesDialog.showModal();
}

/** Reassert the native modal after SiteNotices has processed an open event. */
export function ensureConsentDialog() {
  if (!noticesDialog) return;
  // The visitor may have made a choice while the opening sequence was still
  // settling. Never reopen an empty modal after that choice has dismissed it.
  if (!noticesDialog.querySelector(".lf-consent")) {
    if (noticesDialog.open) noticesDialog.close();
    return;
  }
  if (!noticesDialog.open) noticesDialog.showModal();
}
