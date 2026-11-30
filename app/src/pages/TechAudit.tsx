import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, CalendarDays, Check, ClipboardCheck, Clock, Flame, Mail, MessageSquare, Phone } from "lucide-react";
import type { CSSProperties, FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import FaqList from "@/components/editorial/FaqList";
import FirstLookScope from "@/components/editorial/FirstLookScope";
import techAuditContent from "@/data/tech-audit-content.json";
import clientReviews from "../../preview-content/reviews.json";
import PhoneAction from "@/components/editorial/PhoneAction";
import TimelineStrip from "@/components/dataviz/TimelineStrip";
import { auditRoutes } from "@/data/site";
import { useHaptic } from "@/hooks/useHaptic";
import { trackEvent } from "@/lib/analyticsClient";
import { applyCurrentAttribution, readAttribution } from "@/lib/attribution";
import { safeTechAuditLeadOrigin } from "@/lib/techAuditOrigin";
import { registerFirstLookWebMcp, type FirstLookStageStatus } from "@/lib/firstLookWebMcp";
import { skelImg } from "@/lib/imgSkeleton";
import { inquiryCopyForIntent } from "@/lib/inquiryCopy";
import {
  isInternalTechAuditTest,
  normalizeTechAuditDiscoverySource,
  normalizeTechAuditFollowUpPreference,
  parseTechAuditLeadIntent,
  recordTechAuditAcceptance,
  safeTechAuditReportId,
  TECH_AUDIT_SESSION_KEYS,
  TECH_AUDIT_DISCOVERY_SOURCE_OPTIONS,
  techAuditBusinessProblem,
  techAuditConfirmationPath,
  techAuditContactProblem,
  techAuditContactRoute,
  techAuditFollowUpProblem,
  techAuditPreferredRoute,
  type TechAuditFollowUpPreference,
  type TechAuditDiscoverySource,
  type TechAuditLeadIntent,
} from "@/lib/techAuditContact";
import "@/styles/editorial/tech-audit.css";
import { HELLO_EMAIL, PHONE_DISPLAY, PHONE_HREF, SMS_HREF } from "@/data/contact";

type FieldName = "name" | "business" | "contact" | "follow_up" | "message";
type Step = 1 | 2 | 3;
type TechAuditProps = { idPrefix?: string };

const websiteReview = clientReviews.reviews.find((review) => review.id === "google-review-8")!;

const REQUIRED_FIELDS: { name: Exclude<FieldName, "follow_up">; message: string }[] = [
  { name: "name", message: "Tell us who you are." },
  { name: "contact", message: "Add a phone or email so we can reply." },
  { name: "message", message: "Tell us what you want to improve or build." },
];

const FIELD_LABELS: Record<FieldName, string> = {
  name: "Your name",
  business: "Business or idea",
  contact: "Contact detail",
  follow_up: "How we should reply",
  message: "What happened",
};

const URGENCY_OPTIONS = [
  {
    label: "It’s hurting customers right now",
    copy: "Broken checkout, dead site, or missed calls today.",
    icon: Flame,
  },
  {
    label: "Soon, but nothing is on fire",
    copy: "It works, but it costs you time or money every week.",
    icon: Clock,
  },
  {
    label: "Just planning ahead",
    copy: "You want a clear picture before you commit to anything.",
    icon: CalendarDays,
  },
];

const STEP_TITLES: Record<Step, string> = {
  1: "What needs attention?",
  2: "How urgent is it?",
  3: "Where should we respond?",
};

function composeMessage(symptom: string | null, urgency: string | null): string {
  const lines: string[] = [];
  const route = auditRoutes.find((r) => r.label === symptom);
  if (route) lines.push(`${route.label}: ${route.copy}`);
  if (urgency) lines.push(`Timing: ${urgency}.`);
  return lines.join("\n");
}

/* ---- Draft memory (sessionStorage) --------------------------------------
 * The 3-step flow used to forget everything if you navigated away. Progress
 * now survives within the tab session and is cleared on successful submit.
 * All storage access is guarded — private modes that throw just degrade to
 * the old behavior. */

const DRAFT_KEY = TECH_AUDIT_SESSION_KEYS.draft;
const REPORT_CONTEXT_KEY = TECH_AUDIT_SESSION_KEYS.report;
const WEBSITE_INTENT = "website";
const WEBSITE_ROUTE = auditRoutes[0];
const REPORT_FIRST_LOOK_MESSAGE = "I’d like a free first look at my website.";

function leadIntentFromQuery(params: URLSearchParams): TechAuditLeadIntent {
  return parseTechAuditLeadIntent(params.get("intent")) ?? "general";
}

function queryValue(params: URLSearchParams, key: string, maxLength: number): string {
  return (params.get(key) ?? "").trim().slice(0, maxLength);
}

/**
 * Audit report URLs carry a generated slug such as
 * `example-com-1a2b3c4d`. Treat it as an opaque identifier: accept only the
 * same lowercase ASCII alphabet used by the Audit pipeline, cap its size, and
 * reject malformed input instead of trying to repair it into another report.
 */
function auditReportId(params: URLSearchParams): string {
  return safeTechAuditReportId(params.get("report"));
}

/**
 * The installed PWA is a Web Share Target (see site.webmanifest): when an owner
 * shares their site to the app it lands here as `?url=&text=&title=`. Share
 * sheets are inconsistent about which field carries the link — Safari often
 * puts it in `url`, others bundle it into `text` or `title` — so read `url`
 * first, then pull the first http(s) link out of the other two. Whatever the
 * owner shared is exactly the site they want us to look at.
 */
function sharedWebsiteUrl(params: URLSearchParams): string {
  const direct = queryValue(params, "url", 2048);
  if (direct) return direct;
  const blob = `${params.get("text") ?? ""} ${params.get("title") ?? ""}`;
  const match = blob.match(/https?:\/\/[^\s]+/i);
  return match ? match[0].slice(0, 2048) : "";
}

function composeContextMessage(
  symptom: string | null,
  urgency: string | null,
  websiteUrl: string,
): string {
  const lines = [composeMessage(symptom, urgency)];
  if (websiteUrl) lines.push(`Website: ${websiteUrl}`);
  return lines.filter(Boolean).join("\n");
}

function appendAuditContext(message: string, websiteUrl: string): string {
  const lines = [message];
  if (websiteUrl && !message.includes("Website:")) lines.push(`Website: ${websiteUrl}`);
  return lines.filter(Boolean).join("\n");
}

function urlEncodedFormBody(form: HTMLFormElement): URLSearchParams {
  const body = new URLSearchParams();
  new FormData(form).forEach((value, key) => {
    if (typeof value === "string") body.append(key, value);
  });
  return applyCurrentAttribution(body);
}

type ContactFields = {
  name: string;
  business: string;
  contact: string;
  website_url: string;
  follow_up: TechAuditFollowUpPreference;
  discovery_source: TechAuditDiscoverySource;
};

const EMPTY_FIELDS: ContactFields = {
  name: "",
  business: "",
  contact: "",
  website_url: "",
  follow_up: "fastest",
  discovery_source: "",
};

type Draft = {
  intent: TechAuditLeadIntent;
  step: Step;
  symptom: string | null;
  urgency: string | null;
  message: string;
  messageDirty: boolean;
  fields: ContactFields;
};

function readDraft(): Draft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<Draft>;
    if (!d || typeof d !== "object") return null;
    const step: Step = d.step === 2 ? 2 : d.step === 3 ? 3 : 1;
    const symptom = typeof d.symptom === "string" ? d.symptom : null;
    const urgency = typeof d.urgency === "string" ? d.urgency : null;
    // Drafts written before intent was stored can be identified safely: the
    // general flow cannot reach step 3 without an urgency choice.
    const intent = parseTechAuditLeadIntent(d.intent)
      ?? (step === 3 && symptom === WEBSITE_ROUTE.label && urgency === null
        ? "website"
        : "general");
    const savedFields = d.fields ?? EMPTY_FIELDS;
    return {
      intent,
      step,
      symptom,
      urgency,
      message: typeof d.message === "string" ? d.message : "",
      messageDirty: d.messageDirty === true,
      fields: {
        name: typeof savedFields.name === "string" ? savedFields.name : "",
        business: typeof savedFields.business === "string" ? savedFields.business : "",
        contact: typeof savedFields.contact === "string" ? savedFields.contact : "",
        website_url: typeof savedFields.website_url === "string" ? savedFields.website_url : "",
        follow_up: normalizeTechAuditFollowUpPreference(savedFields.follow_up),
        discovery_source: normalizeTechAuditDiscoverySource(savedFields.discovery_source),
      },
    };
  } catch {
    return null;
  }
}

function writeDraft(draft: Draft): void {
  try {
    window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* storage unavailable — flow still works, it just won’t remember */
  }
}

export function TechAudit({ idPrefix = "" }: TechAuditProps) {
  const [searchParams] = useSearchParams();
  const websiteUrl = sharedWebsiteUrl(searchParams);
  const reportId = auditReportId(searchParams);
  // A shared URL (from the PWA share target) is, by definition, a website the
  // owner wants us to look at. An Audit report is also inherently website
  // context, so either one drops the form into website mode.
  const requestedIntent = leadIntentFromQuery(searchParams);
  const leadIntent: TechAuditLeadIntent = websiteUrl || reportId
    ? WEBSITE_INTENT
    : requestedIntent;
  const websiteIntent = leadIntent === WEBSITE_INTENT;
  // Attribute a lead that arrived via the PWA share target (no explicit source,
  // but the share sheet passed text/title) so shares are measurable.
  const explicitSource = safeTechAuditLeadOrigin(searchParams.get("source"));
  // A website intent expresses interest, not proof of an existing website.
  // Only an owner-supplied URL or report may add automatic website context.
  const noWebsiteLead = websiteIntent && !websiteUrl && !reportId;
  const leadOrigin =
    explicitSource ||
    (reportId ? "audit-lab" : "") ||
    (websiteUrl && (searchParams.has("text") || searchParams.has("title"))
      ? "pwa_share"
      : "littlefightnyc.com");
  const intentMode = leadIntent;
  // Restore any in-tab draft once per mount, before state initializes.
  const draft = useMemo(() => readDraft(), []);
  const activeDraft = draft?.intent === intentMode ? draft : null;
  const reportEntry = Boolean(reportId);
  // A regular website lead receives an automatic prompt. Do not carry that
  // prompt into the no-site route, where it would tell an owner to improve a
  // website they do not have. A report entry is different: a failed automated
  // check does not establish a website problem, so it receives a neutral
  // starter unless the owner has already edited their own note.
  const discardAutomaticWebsiteContext = (noWebsiteLead || reportEntry) && activeDraft?.messageDirty !== true;
  const initialSymptom = discardAutomaticWebsiteContext
    ? null
    : activeDraft?.symptom ?? (websiteIntent ? WEBSITE_ROUTE.label : null);
  const initialUrgency = discardAutomaticWebsiteContext
    ? null
    : activeDraft?.urgency ?? null;
  const initialMessage = reportEntry
    ? activeDraft?.messageDirty
      ? activeDraft.message
      : appendAuditContext(REPORT_FIRST_LOOK_MESSAGE, websiteUrl)
    : appendAuditContext(
      discardAutomaticWebsiteContext
        ? ""
        : activeDraft?.message || composeMessage(initialSymptom, initialUrgency),
      websiteUrl,
    );
  // Open on the real form. Owners can describe the problem in their own words
  // without completing a symptom quiz first.
  const [step, setStep] = useState<Step>(3);
  const [symptom, setSymptom] = useState<string | null>(initialSymptom);
  const [urgency, setUrgency] = useState<string | null>(initialUrgency);
  const [message, setMessage] = useState(initialMessage);
  const [messageDirty, setMessageDirty] = useState(
    discardAutomaticWebsiteContext ? false : activeDraft?.messageDirty ?? false,
  );
  const firstLookStateRef = useRef({ message: initialMessage, messageDirty: discardAutomaticWebsiteContext ? false : activeDraft?.messageDirty ?? false });
  const firstLookPendingRef = useRef<{
    message: string;
    resolve: (status: FirstLookStageStatus) => void;
  } | null>(null);
  // Keep a shared site URL visible and editable. A bare domain, Google Business
  // Profile, or social URL are all useful context, so this is intentionally a
  // plain text field rather than a type=url control that rejects domain-only input.
  const replyOptionsRef = useRef<HTMLDetailsElement>(null);
  const [fields, setFields] = useState<ContactFields>(() => ({
    ...EMPTY_FIELDS,
    ...activeDraft?.fields,
    website_url: activeDraft?.fields.website_url?.trim() || websiteUrl,
  }));
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitIssue, setSubmitIssue] = useState("");
  const [showContactFallback, setShowContactFallback] = useState(false);
  // Payoff beat — plays once when step 3 is REACHED with both choices made
  // (not when a saved draft restores straight into step 3).
  const [payoff, setPayoff] = useState(false);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const mountedRef = useRef(false);
  const auditStartedRef = useRef(false);
  const submissionInFlightRef = useRef(false);
  const submissionAttemptRef = useRef(0);
  const submissionControllerRef = useRef<AbortController | null>(null);
  const attribution = readAttribution();
  const contactRoute = techAuditContactRoute(fields.contact);
  const supportIntent = leadIntent === "support";
  const contactInputType = fields.follow_up === "email"
    ? "email"
    : fields.follow_up === "text" || fields.follow_up === "phone"
      ? "tel"
      : "text";
  const contactAutoComplete = fields.follow_up === "email"
    ? "email"
    : fields.follow_up === "text" || fields.follow_up === "phone"
      ? "tel"
      : "off";
  const contactInputMode = fields.follow_up === "email"
    ? "email"
    : fields.follow_up === "text" || fields.follow_up === "phone"
      ? "tel"
      : "text";
  const internalTest = isInternalTechAuditTest(fields.contact, message);
  const preferredRoute = contactRoute
    ? techAuditPreferredRoute(contactRoute, fields.follow_up)
    : null;
  const confirmationPath = techAuditConfirmationPath({
    intent: leadIntent,
    replyRoute: preferredRoute,
    reportId,
    discoverySource: fields.discovery_source,
    internalTest,
  });
  const inquiryCopy = inquiryCopyForIntent(leadIntent);
  // The standalone inquiry can remain mounted behind a reader-launched
  // inquiry. The reader receives a prefix only in that nested case so labels
  // and descriptions never resolve to the background form.
  const domId = (name: string) => `${idPrefix}${name}`;
  const detailTitleId = domId("detail-title");
  const stepTitleId = domId("fit-step-title");
  const botFieldId = domId("bot-field");
  const nameId = domId("fit-name");
  const nameErrorId = domId("fit-name-error");
  const businessId = domId("fit-business");
  const businessHintId = domId("fit-business-hint");
  const businessErrorId = domId("fit-business-error");
  const contactId = domId("fit-contact");
  const contactErrorId = domId("fit-contact-error");
  const followUpId = domId("fit-follow-up");
  const followUpNoteId = domId("fit-follow-up-note");
  const followUpErrorId = domId("fit-follow-up-error");
  const messageId = domId("fit-message");
  const messageNoteId = domId("fit-message-note");
  const messageErrorId = domId("fit-message-error");
  const websiteUrlId = domId("fit-website-url");
  const websiteUrlHintId = domId("fit-website-url-hint");
  const discoverySourceId = domId("fit-discovery-source");
  const errorSummaryId = domId("fit-error-summary");
  const exampleTitleId = domId("lf-audit-example-title");
  const errorEntries = Object.entries(errors) as [FieldName, string][];
  const fieldIds: Record<FieldName, string> = {
    name: nameId,
    business: businessId,
    contact: contactId,
    follow_up: followUpId,
    message: messageId,
  };
  // Tactile feedback on the intake (Android/Chrome; a no-op elsewhere): a light
  // tap as each step advances, a confident triple on a clean submit, a longer
  // buzz when validation blocks it.
  const hapticStep = useHaptic(8);
  const hapticSubmit = useHaptic([12, 40, 12]);
  const hapticError = useHaptic([26, 40, 26]);
  // Move focus to the step heading on step change (not on first paint).
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  // Keep the draft current — progress survives navigate-away-and-back.
  useEffect(() => {
    writeDraft({ intent: intentMode, step, symptom, urgency, message, messageDirty, fields });
  }, [intentMode, step, symptom, urgency, message, messageDirty, fields]);

  // The WebMCP action has no submission capability. It stages text in this
  // controlled textarea and waits for React to render it before answering.
  useEffect(() => {
    firstLookStateRef.current = { message, messageDirty };
    const pending = firstLookPendingRef.current;
    if (!pending) return;
    firstLookPendingRef.current = null;
    pending.resolve(message === pending.message && messageDirty ? "ready_for_review" : "unavailable");
  }, [message, messageDirty]);

  const stageFirstLookRequest = useCallback(async (nextMessage: string): Promise<FirstLookStageStatus> => {
    const current = firstLookStateRef.current;
    if (current.messageDirty && current.message.trim() && current.message.trim() !== nextMessage) {
      return "draft_conflict";
    }
    if (current.message.trim() === nextMessage) return "ready_for_review";
    if (firstLookPendingRef.current) return "unavailable";

    return new Promise((resolve) => {
      firstLookPendingRef.current = { message: nextMessage, resolve };
      setMessage(nextMessage);
      setMessageDirty(true);
    });
  }, [setMessage, setMessageDirty]);

  useEffect(() => {
    const unregister = registerFirstLookWebMcp({ stage: stageFirstLookRequest });
    return () => {
      const pending = firstLookPendingRef.current;
      firstLookPendingRef.current = null;
      pending?.resolve("unavailable");
      unregister();
    };
  }, [stageFirstLookRequest]);

  // The beat is one-shot: disarm after it has played so re-renders and
  // later step changes can never replay it.
  useEffect(() => {
    if (!payoff) return undefined;
    const id = window.setTimeout(() => setPayoff(false), 1600);
    return () => window.clearTimeout(id);
  }, [payoff]);

  // If the page is restored from the back/forward cache (e.g. the user hit
  // Back after a failed native POST), un-stick the loading state so the
  // submit button works again and the preserved draft can be re-sent.
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      // A form page restored from BFCache may have been frozen while a request
      // was still pending. Retire that attempt so the owner can retry, and do
      // not let an old response redirect or overwrite the restored form.
      submissionAttemptRef.current += 1;
      submissionControllerRef.current?.abort();
      submissionControllerRef.current = null;
      submissionInFlightRef.current = false;
      setSubmitting(false);
      try {
        window.sessionStorage.removeItem(TECH_AUDIT_SESSION_KEYS.submitted);
        window.sessionStorage.removeItem(TECH_AUDIT_SESSION_KEYS.internalTest);
      } catch {
        /* Storage can be unavailable; the restored form remains usable. */
      }
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  function setField<Name extends keyof ContactFields>(name: Name, value: ContactFields[Name]) {
    if (value.trim()) trackAuditStarted(`field_${name}`);
    setFields((prev) => ({ ...prev, [name]: value }));
  }

  function trackAuditStarted(entryPoint: string) {
    if (auditStartedRef.current) return;
    auditStartedRef.current = true;
    trackEvent("tech_audit_started", {
      entry_point: entryPoint,
      intent: leadIntent,
      page_path: "/tech-audit/",
    });
  }

  function trackAuditFailure(category: string, field?: string) {
    if (isInternalTechAuditTest(fields.contact, message)) return;
    trackEvent("tech_audit_failed", {
      intent: leadIntent,
      failure_category: category,
      ...(field ? { field_name: field } : {}),
    });
  }

  /* Inline validation (§6.2): check a required field when the user leaves it,
   * and clear its error the moment they fix it — never wait for submit. */
  function validateField(name: FieldName, value: string) {
    if (name === "contact") {
      const contactIssue = techAuditContactProblem(value);
      const followUpIssue = contactIssue
        ? null
        : techAuditFollowUpProblem(value, fields.follow_up);
      setErrors((prev) => {
        const next = { ...prev };
        if (contactIssue) next.contact = contactIssue;
        else delete next.contact;
        if (followUpIssue) next.follow_up = followUpIssue;
        else delete next.follow_up;
        return next;
      });
      return;
    }
    if (name === "business") {
      const problem = techAuditBusinessProblem(value, leadIntent);
      setErrors((prev) => {
        const next = { ...prev };
        if (problem) next.business = problem;
        else delete next.business;
        return next;
      });
      return;
    }
    const rule = REQUIRED_FIELDS.find((f) => f.name === name);
    if (!rule) return;
    const problem = value.trim() === "" ? rule.message : null;
    setErrors((prev) => {
      const next = { ...prev };
      if (problem) next[name] = problem;
      else delete next[name];
      return next;
    });
  }

  function setFollowUpPreference(value: string) {
    const preference = normalizeTechAuditFollowUpPreference(value);
    setField("follow_up", preference);
    const problem = techAuditFollowUpProblem(fields.contact, preference);
    setErrors((prev) => {
      if (!problem && !prev.follow_up) return prev;
      const next = { ...prev };
      if (problem) next.follow_up = problem;
      else delete next.follow_up;
      return next;
    });
  }

  function clearErrorIfFilled(name: FieldName, value: string) {
    if (value.trim() === "") return;
    setErrors((prev) => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
  }

  function fieldClass(name: FieldName, value: string) {
    if (errors[name]) return " is-error";
    if (value.trim()) return " is-valid";
    return "";
  }

  function pickSymptom(label: string) {
    trackAuditStarted("symptom");
    trackEvent("intake_step_1", {
      selection: label,
      intent: leadIntent,
    });
    setSymptom(label);
    if (!messageDirty) {
      setMessage(composeContextMessage(label, urgency, websiteUrl));
    }
    hapticStep();
    setStep(2);
  }

  function pickUrgency(label: string) {
    trackAuditStarted("urgency");
    trackEvent("intake_step_2", {
      selection: label,
      intent: leadIntent,
    });
    setUrgency(label);
    if (!messageDirty) {
      setMessage(composeContextMessage(symptom, label, websiteUrl));
    }
    if (symptom) setPayoff(true);
    hapticStep();
    setStep(3);
  }

  function skipToForm(fromStep: 1 | 2) {
    trackAuditStarted(`skip_step_${fromStep}`);
    trackEvent(`intake_step_${fromStep}`, {
      skipped: true,
      intent: leadIntent,
    });
    hapticStep();
    setStep(3);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (event.defaultPrevented || submissionInFlightRef.current) {
      event.preventDefault();
      return;
    }
    const form = event.currentTarget;
    const nextErrors: Partial<Record<FieldName, string>> = {};

    for (const name of ["name", "business", "contact", "follow_up", "message"] as const) {
      const el = form.elements.namedItem(name) as
        | HTMLInputElement
        | HTMLSelectElement
        | HTMLTextAreaElement
        | null;
      const value = el?.value ?? "";
      if (name === "contact") {
        const problem = techAuditContactProblem(value);
        if (problem) nextErrors.contact = problem;
      } else if (name === "follow_up") {
        const preference = normalizeTechAuditFollowUpPreference(value);
        const contact = (form.elements.namedItem("contact") as HTMLInputElement | null)?.value ?? "";
        const problem = value !== preference
          ? "Choose how you want us to reply."
          : techAuditFollowUpProblem(contact, preference);
        if (problem) nextErrors.follow_up = problem;
      } else if (name === "business") {
        const problem = techAuditBusinessProblem(value, leadIntent);
        if (problem) nextErrors.business = problem;
      } else {
        const field = REQUIRED_FIELDS.find((candidate) => candidate.name === name);
        if (value.trim() === "" && field) nextErrors[name] = field.message;
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      event.preventDefault();
      trackAuditFailure("validation", Object.keys(nextErrors)[0]);
      setSubmitIssue("");
      setShowContactFallback(false);
      setErrors(nextErrors);
      if (nextErrors.follow_up && replyOptionsRef.current) replyOptionsRef.current.open = true;
      hapticError();
      const first = form.elements.namedItem(
        Object.keys(nextErrors)[0],
      ) as HTMLElement | null;
      first?.focus();
      return;
    }

    setSubmitIssue("");
    setShowContactFallback(false);
    // A native POST cannot recover an offline request. Keep the completed
    // form in place, persist the same draft as a navigation would, and let the
    // owner retry when their connection returns. This must precede all submit
    // tracking so a request that never left the device is not counted.
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      event.preventDefault();
      trackAuditFailure("offline");
      writeDraft({ intent: intentMode, step, symptom, urgency, message, messageDirty, fields });
      setSubmitting(false);
      setSubmitIssue("Your request was not sent because you’re offline. Your answers are still here.");
      setShowContactFallback(true);
      hapticError();
      return;
    }

    trackAuditStarted("valid_submit");

    const submittedContact = (
      form.elements.namedItem("contact") as HTMLInputElement | null
    )?.value ?? "";
    const submittedMessage = (form.elements.namedItem("message") as HTMLTextAreaElement | null)?.value ?? "";
    const submittedInternalTest = isInternalTechAuditTest(submittedContact, submittedMessage);
    const submittedPreference = normalizeTechAuditFollowUpPreference(
      (form.elements.namedItem("follow_up") as HTMLSelectElement | null)?.value,
    );
    const submittedContactRoute = techAuditContactRoute(submittedContact);
    const discoveryInput = form.elements.namedItem("discovery_source") as
      | HTMLInputElement
      | HTMLSelectElement
      | null;
    const submittedDiscoverySource = normalizeTechAuditDiscoverySource(discoveryInput?.value);
    // This select is optional. In the hydrated path, normalize its native
    // payload before the browser submits and analytics observes the event.
    if (discoveryInput) discoveryInput.value = submittedDiscoverySource;
    const submittedReplyRoute = submittedContactRoute
      ? techAuditPreferredRoute(submittedContactRoute, submittedPreference)
      : null;
    const subjectInput = form.elements.namedItem("subject") as HTMLInputElement | null;
    if (subjectInput) subjectInput.value = submittedInternalTest
      ? "Internal Little Fight NYC test — not a lead"
      : websiteIntent ? "New Little Fight NYC website project" : "New Little Fight NYC Tech Audit";
    // Re-resolve from the submitted DOM values so the native redirect always
    // carries the exact, consented response route even before React re-renders.
    form.setAttribute("action", techAuditConfirmationPath({
      intent: leadIntent,
      replyRoute: submittedReplyRoute,
      reportId,
      discoverySource: submittedDiscoverySource,
      internalTest: submittedInternalTest,
    }));

    // Keep a normal HTML form for no-JavaScript browsers. In a hydrated
    // browser, use the identical same-origin, URL-encoded Netlify POST so a
    // rejected connection can leave this exact form and its values in place.
    // The confirmation route is only opened after the endpoint accepts it.
    event.preventDefault();
    submissionInFlightRef.current = true;
    const submissionAttempt = submissionAttemptRef.current + 1;
    submissionAttemptRef.current = submissionAttempt;
    setErrors({});
    try {
      // A pending request is not an accepted inquiry. Clear any previous
      // attempt before starting; /thanks/ must wait for a successful response.
      window.sessionStorage.removeItem(TECH_AUDIT_SESSION_KEYS.submitted);
      window.sessionStorage.removeItem(TECH_AUDIT_SESSION_KEYS.internalTest);
      window.sessionStorage.setItem(
        TECH_AUDIT_SESSION_KEYS.intent,
        leadIntent,
      );
      if (submittedReplyRoute) {
        window.sessionStorage.setItem(
          TECH_AUDIT_SESSION_KEYS.replyRoute,
          submittedReplyRoute,
        );
      } else {
        window.sessionStorage.removeItem(TECH_AUDIT_SESSION_KEYS.replyRoute);
      }
      if (reportId) {
        window.sessionStorage.setItem(REPORT_CONTEXT_KEY, reportId);
      } else {
        window.sessionStorage.removeItem(REPORT_CONTEXT_KEY);
      }
      if (submittedDiscoverySource) {
        window.sessionStorage.setItem(
          TECH_AUDIT_SESSION_KEYS.discoverySource,
          submittedDiscoverySource,
        );
      } else {
        window.sessionStorage.removeItem(TECH_AUDIT_SESSION_KEYS.discoverySource);
      }
    } catch {
      /* Storage can be unavailable; submission still proceeds. */
    }
    setSubmitting(true);

    const submitAction = form.action;
    const requestBody = urlEncodedFormBody(form);
    const requestController = new AbortController();
    let responseStatus = 0;
    submissionControllerRef.current = requestController;
    const requestTimeout = window.setTimeout(() => requestController.abort(), 20_000);
    void fetch(submitAction, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: requestBody.toString(),
      credentials: "same-origin",
      redirect: "follow",
      signal: requestController.signal,
    }).then((response) => {
      if (submissionAttempt !== submissionAttemptRef.current) return;
      responseStatus = response.status;
      if (!response.ok) throw new Error(`Form request returned ${response.status}`);
      try {
        recordTechAuditAcceptance(window.sessionStorage, response, submittedInternalTest);
      } catch {
        // Storage is optional; acceptance and navigation must still succeed.
      }
      hapticSubmit();
      if (!submittedInternalTest) {
        trackEvent("tech_audit_submit", {
          form_name: "tech-audit-scratch",
          page_path: "/tech-audit/",
          intent: leadIntent,
          ...(submittedDiscoverySource ? { discovery_source: submittedDiscoverySource } : {}),
        });
      }
      window.location.assign(submitAction);
    }).catch(() => {
      if (submissionAttempt !== submissionAttemptRef.current) return;
      trackAuditFailure(requestController.signal.aborted ? "timeout" : responseStatus ? "rejected" : "network");
      submissionInFlightRef.current = false;
      submissionControllerRef.current = null;
      setSubmitting(false);
      setSubmitIssue("Your request was not confirmed sent. Your answers are still here.");
      setShowContactFallback(true);
      try {
        window.sessionStorage.removeItem(TECH_AUDIT_SESSION_KEYS.submitted);
        window.sessionStorage.removeItem(TECH_AUDIT_SESSION_KEYS.internalTest);
      } catch {
        /* Storage can be unavailable; the preserved visible form still recovers. */
      }
      hapticError();
    }).finally(() => {
      window.clearTimeout(requestTimeout);
      if (submissionAttempt === submissionAttemptRef.current) {
        submissionControllerRef.current = null;
      }
    });
  }

  const replyFields = (
    <>
      <div className={`lf-audit__field${errors.follow_up ? " is-error" : ""}`}>
        <label htmlFor={followUpId}>Best way to reach you</label>
        <select
          id={followUpId}
          name="follow_up"
          value={fields.follow_up}
          onChange={(e) => setFollowUpPreference(e.target.value)}
          aria-invalid={errors.follow_up ? true : undefined}
          aria-describedby={
            errors.follow_up
              ? `${followUpNoteId} ${followUpErrorId}`
              : followUpNoteId
          }
        >
          <option value="fastest">Whatever’s fastest</option>
          <option value="text">Text me</option>
          <option value="phone">Call me</option>
          <option value="email">Email me</option>
        </select>
        <p className="lf-audit__note" id={followUpNoteId}>
          We use only the route you choose. Text and phone need a phone number;
          email needs an email address.
        </p>
        {errors.follow_up && (
          <p className="lf-audit__error" role="alert" id={followUpErrorId}>
            {errors.follow_up}
          </p>
        )}
      </div>
      {supportIntent ? (
        <input type="hidden" name="discovery_source" value="" />
      ) : (
        <div className="lf-audit__field lf-audit__field--full">
          <label htmlFor={discoverySourceId}>How did you first hear about us? <span>(optional)</span></label>
          <select
            id={discoverySourceId}
            name="discovery_source"
            value={fields.discovery_source}
            onChange={(e) => setField("discovery_source", normalizeTechAuditDiscoverySource(e.target.value))}
          >
            <option value="">Choose one</option>
            {TECH_AUDIT_DISCOVERY_SOURCE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </div>
      )}
    </>
  );

  return (
    <>
      <section
        className="lf-audit-intro"
        aria-labelledby={detailTitleId}
        data-lf-owner-intro="true"
        data-lf-intent={leadIntent}
        style={{ "--lf-audit-intent": inquiryCopy.accent } as CSSProperties}
      >
        <div className="lf-audit-intro__inner">
          <div className="lf-audit-intro__copy">
            {!supportIntent && (
              <p className="lf-audit-intro__eyebrow">
                <ClipboardCheck size={18} strokeWidth={1.8} aria-hidden="true" />
                {inquiryCopy.eyebrow}
              </p>
            )}
            <h1 id={detailTitleId}>{inquiryCopy.title}</h1>
            <p>{inquiryCopy.summary}</p>
            {websiteIntent && <p className="lf-audit-intro__assurance">{inquiryCopy.assurance}</p>}
            {websiteIntent && (
              <figure className="lf-audit-intro__quote">
                <blockquote>“{websiteReview.excerpt}”</blockquote>
                <figcaption>Rachel · Hair By Rachel, Phoenix · <Link to="/reviews/google-review-8/">Read her Google review</Link></figcaption>
              </figure>
            )}
            {!supportIntent && (
              <>
                {!websiteIntent && <FirstLookScope compact />}
                <div className="lf-audit-intro__reach" data-lf-contact-rail="true">
                  <div className="lf-audit-intro__channels" aria-label="Reach Little Fight NYC now">
                    <a href={PHONE_HREF} data-lf-label="audit_intro_phone">
                      <Phone size={16} strokeWidth={2} aria-hidden="true" />
                      Call {PHONE_DISPLAY}
                    </a>
                    <a href={SMS_HREF} data-lf-label="audit_intro_sms">
                      <MessageSquare size={16} strokeWidth={2} aria-hidden="true" />
                      Text
                    </a>
                    <a href={`mailto:${HELLO_EMAIL}`} data-lf-label="audit_intro_email">
                      <Mail size={16} strokeWidth={2} aria-hidden="true" />
                      Email
                    </a>
                    <a href={`#${stepTitleId}`} data-lf-label="audit_intro_form">
                      {websiteIntent ? "Start my brief +" : "Write your message +"}
                    </a>
                  </div>
                  <p className="lf-audit-intro__hours">
                    9am–9pm Eastern: a human answers. After hours: leave a message.
                  </p>
                  <p className="lf-audit-intro__contact-details">
                    <span>Phone: {PHONE_DISPLAY}</span>
                    <span>Email: {HELLO_EMAIL}</span>
                  </p>
                </div>
              </>
            )}
          </div>
          {!supportIntent && <article className="lf-audit-intro__proof">
            <Link
              className="lf-audit-intro__proof-image"
              to="/case-studies/hair-by-rachel-charles/"
              aria-label="Read the Hair By Rachel case study"
            >
              <picture>
                <source media="(min-width: 64rem)" srcSet="/assets/cases/2026-09-29/case-hair-by-rachel-charles-desktop-1440.webp" />
                <source media="(min-width: 48rem)" srcSet="/assets/cases/2026-09-29/case-hair-by-rachel-charles-tablet-1024.webp" />
                <img {...skelImg} src="/assets/cases/2026-09-29/case-hair-by-rachel-charles-mobile-390.webp" alt="The Hair By Rachel booking website with Rachel’s name and portrait visible" width={780} height={1688} loading="lazy" decoding="async" />
              </picture>
            </Link>
            <span className="lf-audit-intro__caption">Hair By Rachel — a real client website, with clear services, work to explore, and a direct path to book.</span>
            <span className="lf-audit-intro__proof-links">
              <Link to="/case-studies/hair-by-rachel-charles/">See the website and what we improved</Link>
            </span>
          </article>}
        </div>
      </section>

      <section className="lf-audit">
        <div className="lf-audit__inner">
          <div className="lf-audit__flow">
            {step === 1 && (
              <div className="lf-audit__step">
                <h2
                  className="lf-audit__step-title"
                  id={stepTitleId}
                  tabIndex={-1}
                  ref={headingRef}
                >
                  {websiteIntent ? "What needs to change on your website?" : STEP_TITLES[1]}
                </h2>
                <p className="lf-audit__step-sub">
                  {websiteIntent
                    ? "We opened the website path. Keep it, or choose the problem that sounds closest."
                    : "Pick the closest fit. It helps us understand the problem. You can say more later."}
                </p>
                <div
                  className="lf-audit__cards"
                  role="group"
                  aria-labelledby={stepTitleId}
                >
                  {auditRoutes.map((route) => {
                    const Icon = route.icon;
                    const active = symptom === route.label;
                    return (
                      <button
                        key={route.label}
                        type="button"
                        className={`lf-audit__card${active ? " is-active" : ""}`}
                        aria-pressed={active}
                        onClick={() => pickSymptom(route.label)}
                      >
                        <span className="lf-audit__card-chip" aria-hidden="true">
                          <Icon size={20} strokeWidth={1.75} />
                        </span>
                        <span className="lf-audit__card-label">{route.label}</span>
                        <span className="lf-audit__card-check" aria-hidden="true">
                          <Check size={14} strokeWidth={2.5} />
                        </span>
                        <span className="lf-audit__card-copy">{route.copy}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="lf-audit__step-nav">
                  {websiteIntent && symptom && (
                    <button
                      type="button"
                      className="lf-audit__continue"
                      onClick={() => pickSymptom(symptom)}
                    >
                      Continue <Plus size={15} strokeWidth={2} aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="lf-audit__skip"
                    onClick={() => skipToForm(1)}
                  >
                    Write a brief instead <Plus size={15} strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="lf-audit__step">
                <h2
                  className="lf-audit__step-title"
                  id={stepTitleId}
                  tabIndex={-1}
                  ref={headingRef}
                >
                  {STEP_TITLES[2]}
                </h2>
                <p className="lf-audit__step-sub">
                  An honest answer is fine. It sets how fast we move.
                </p>
                <div
                  className="lf-audit__cards lf-audit__cards--three"
                  role="group"
                  aria-labelledby={stepTitleId}
                >
                  {URGENCY_OPTIONS.map((option) => {
                    const Icon = option.icon;
                    const active = urgency === option.label;
                    return (
                      <button
                        key={option.label}
                        type="button"
                        className={`lf-audit__card${active ? " is-active" : ""}`}
                        aria-pressed={active}
                        onClick={() => pickUrgency(option.label)}
                      >
                        <span className="lf-audit__card-chip" aria-hidden="true">
                          <Icon size={20} strokeWidth={1.75} />
                        </span>
                        <span className="lf-audit__card-label">{option.label}</span>
                        <span className="lf-audit__card-check" aria-hidden="true">
                          <Check size={14} strokeWidth={2.5} />
                        </span>
                        <span className="lf-audit__card-copy">{option.copy}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="lf-audit__step-nav">
                  <button
                    type="button"
                    className="lf-audit__back"
                    onClick={() => setStep(1)}
                  >
                    <Plus size={15} strokeWidth={2} aria-hidden="true" /> Back
                  </button>
                  <button
                    type="button"
                    className="lf-audit__skip"
                    onClick={() => skipToForm(2)}
                  >
                    Skip to the form <Plus size={15} strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="lf-audit__step">
                <h2
                  className={`lf-audit__step-title${
                    payoff ? " lf-audit__step-title--payoff" : ""
                  }`}
                  id={stepTitleId}
                  tabIndex={-1}
                  ref={headingRef}
                >
                  {websiteIntent ? "Tell us about your project" : "Where should we respond?"}
                </h2>

                <form
                  className="lf-audit__form"
                  data-clarity-mask="true"
                  name="tech-audit-scratch"
                  method="POST"
                  action={confirmationPath}
                  data-netlify="true"
                  netlify-honeypot="bot-field"
                  onSubmit={handleSubmit}
                  noValidate={typeof window !== "undefined"}
                >
                  <input type="hidden" name="form-name" value="tech-audit-scratch" />
                  <input type="hidden" name="subject" value={internalTest ? "Internal Little Fight NYC test — not a lead" : websiteIntent ? "New Little Fight NYC website project" : "New Little Fight NYC Tech Audit"} />
                  <input type="hidden" name="source" value="littlefightnyc.com/tech-audit" />
                  <input type="hidden" name="intent" value={leadIntent} />
                  <input type="hidden" name="lead_origin" value={leadOrigin} />
                  {/* Always render the field so Netlify's build-time form
                      detector registers it; malformed or absent context posts
                      an empty value, never unchecked query input. */}
                  <input type="hidden" name="report_id" value={reportId} />
                  {symptom && <input type="hidden" name="symptom" value={symptom} />}
                  {urgency && <input type="hidden" name="urgency" value={urgency} />}
                  {Object.entries(attribution).map(([key, value]) => (
                    <input key={key} type="hidden" name={key} value={value} />
                  ))}
                  <p className="lf-audit__honeypot" aria-hidden="true">
                    <label htmlFor={botFieldId}>Do not fill this out</label>
                    <input id={botFieldId} name="bot-field" tabIndex={-1} autoComplete="off" />
                  </p>

                  {errorEntries.length > 0 && (
                    <div className="lf-audit__error-summary" role="alert" aria-labelledby={errorSummaryId}>
                      <p id={errorSummaryId}>Check these before sending:</p>
                      <ul>
                        {errorEntries.map(([name, problem]) => (
                          <li key={name}>
                            <a href={`#${fieldIds[name]}`}>
                              {name === "message" && websiteIntent ? inquiryCopy.messageLabel : FIELD_LABELS[name]}: {problem}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className={`lf-audit__field${fieldClass("name", fields.name)}`}>
                    <label htmlFor={nameId}>Your name</label>
                    <input
                      id={nameId}
                      name="name"
                      autoComplete="name"
                      required
                      value={fields.name}
                      onChange={(e) => {
                        setField("name", e.target.value);
                        clearErrorIfFilled("name", e.target.value);
                      }}
                      onBlur={(e) => validateField("name", e.target.value)}
                      aria-invalid={errors.name ? true : undefined}
                      aria-describedby={errors.name ? nameErrorId : undefined}
                    />
                    {errors.name && (
                      <p className="lf-audit__error" role="alert" id={nameErrorId}>
                        {errors.name}
                      </p>
                    )}
                  </div>

                  <div className={`lf-audit__field${fieldClass("business", fields.business)}`}>
                    <label htmlFor={businessId}>
                      {supportIntent ? "Business name (optional)" : "Business or idea"}
                    </label>
                    <input
                      id={businessId}
                      name="business"
                      autoComplete="organization"
                      required={!supportIntent}
                      value={fields.business}
                      onChange={(e) => {
                        setField("business", e.target.value);
                        clearErrorIfFilled("business", e.target.value);
                      }}
                      onBlur={(e) => validateField("business", e.target.value)}
                      aria-invalid={errors.business ? true : undefined}
                      aria-describedby={`${businessHintId}${errors.business ? ` ${businessErrorId}` : ""}`}
                    />
                    <p className="lf-audit__hint" id={businessHintId}>
                      {supportIntent
                        ? "Helpful if you have it. We can ask later."
                        : "No name yet? Tell us what you are starting."}
                    </p>
                    {errors.business && (
                      <p className="lf-audit__error" role="alert" id={businessErrorId}>
                        {errors.business}
                      </p>
                    )}
                  </div>

                  <div className="lf-audit__field lf-audit__field--full">
                    <label htmlFor={websiteUrlId}>
                      Website or business profile link <span>(optional)</span>
                    </label>
                    <input
                      id={websiteUrlId}
                      name="website_url"
                      type="text"
                      inputMode="url"
                      autoComplete="url"
                      autoCapitalize="none"
                      spellCheck={false}
                      maxLength={2048}
                      placeholder="yourbusiness.com"
                      value={fields.website_url}
                      onChange={(e) => setField("website_url", e.target.value)}
                      aria-describedby={websiteUrlHintId}
                    />
                    <p className="lf-audit__hint" id={websiteUrlHintId}>
                      A website, Google profile, or social link. Leave blank if you’re starting fresh.
                    </p>
                  </div>

                  <div className={`lf-audit__field${fieldClass("contact", fields.contact)}`}>
                    <label htmlFor={contactId}>
                      {fields.follow_up === "email"
                        ? "Email"
                        : fields.follow_up === "text" || fields.follow_up === "phone"
                          ? "Phone"
                          : "Phone or email"}
                    </label>
                    <input
                      id={contactId}
                      name="contact"
                      type={contactInputType}
                      autoComplete={contactAutoComplete}
                      inputMode={contactInputMode}
                      autoCapitalize="none"
                      spellCheck={false}
                      maxLength={contactInputType === "tel" ? 40 : 254}
                      required
                      placeholder={
                        fields.follow_up === "email"
                          ? "hello@yourshop.com"
                          : fields.follow_up === "text" || fields.follow_up === "phone"
                            ? "(646) 555-0118"
                            : "(646) 555-0118 or hello@yourshop.com"
                      }
                      value={fields.contact}
                      onChange={(e) => {
                        setField("contact", e.target.value);
                        clearErrorIfFilled("contact", e.target.value);
                      }}
                      onBlur={(e) => validateField("contact", e.target.value)}
                      aria-invalid={errors.contact ? true : undefined}
                      aria-describedby={errors.contact ? contactErrorId : undefined}
                    />
                    {errors.contact && (
                      <p className="lf-audit__error" role="alert" id={contactErrorId}>
                        {errors.contact}
                      </p>
                    )}
                  </div>


                  <div
                    className={`lf-audit__field lf-audit__field--full${
                      fieldClass("message", message)
                    }`}
                  >
                    <label htmlFor={messageId}>{inquiryCopy.messageLabel}</label>
                    <textarea
                      id={messageId}
                      name="message"
                      rows={5}
                      required
                      value={message}
                      onChange={(e) => {
                        if (e.target.value.trim()) trackAuditStarted("field_message");
                        setMessage(e.target.value);
                        setMessageDirty(true);
                        clearErrorIfFilled("message", e.target.value);
                      }}
                      onBlur={(e) => validateField("message", e.target.value)}
                      placeholder={inquiryCopy.messagePlaceholder}
                      aria-invalid={errors.message ? true : undefined}
                      aria-describedby={
                        errors.message ? messageErrorId : messageNoteId
                      }
                    />
                    <p className="lf-audit__note" id={messageNoteId}>
                      {websiteIntent
                        ? "A short brief is enough. If known, add your city, website or social link, budget and launch date. No passwords or private customer data."
                        : "No passwords or private customer data. A short sentence is enough. If helpful, add your city, social page, or how customers find you."}
                    </p>
                    {errors.message && (
                      <p className="lf-audit__error" role="alert" id={messageErrorId}>
                        {errors.message}
                      </p>
                    )}
                  </div>

                  {websiteIntent ? (
                    <details
                      className="lf-audit__preferences"
                      ref={replyOptionsRef}
                    >
                      <summary>Reply preference &amp; how you found us <span>(optional)</span></summary>
                      <div className="lf-audit__preferences-fields">{replyFields}</div>
                    </details>
                  ) : replyFields}

                  <button
                    className="lf-audit__submit"
                    type="submit"
                    disabled={submitting}
                    aria-busy={submitting ? true : undefined}
                  >
                    {submitting ? (
                      <>
                        <span className="lf-audit__spinner" aria-hidden="true" />
                        Sending…
                      </>
                    ) : (
                      <>
                        {inquiryCopy.submitLabel}{" "}
                        <Plus size={16} strokeWidth={2} aria-hidden="true" />
                      </>
                    )}
                  </button>
                  <p className="lf-audit__submit-status" role="status" aria-live="polite" aria-atomic="true">
                    {submitIssue || (submitting ? "Sending securely. Keep this tab open for confirmation." : "")}
                  </p>
                  {showContactFallback && (
                    <p className="lf-audit__submit-recovery">
                      Reconnect and try again, or call <a href={PHONE_HREF} data-lf-label="tech_audit_form_phone">{PHONE_DISPLAY}</a>.
                    </p>
                  )}
                  <p className="lf-audit__assurance">
                    {supportIntent ? (
                      <>9am-9pm Eastern: a human answers. After hours: leave a message.</>
                    ) : (
                      <>Free first look / No obligation / We reply 9am-9pm Eastern / Urgent? Call <a href={PHONE_HREF} data-lf-label="tech_audit_form_phone">{PHONE_DISPLAY}</a></>
                    )}
                  </p>
                  <p className="lf-audit__assurance lf-audit__assurance--data">
                    Your details stay with Little Fight NYC. We use them only to understand
                    the request and prepare the right response.
                  </p>
                  {supportIntent && (
                    <p className="lf-audit__contact-details">
                      Prefer another device? Phone: {PHONE_DISPLAY} · Email: {HELLO_EMAIL}
                    </p>
                  )}
                </form>

              </div>
            )}

          </div>

          <aside className="lf-audit__aside">
            <p className="lf-audit__aside-label">Direct line</p>
            <PhoneAction
              className="lf-audit__aside-phone"
              analyticsLabel="tech_audit_aside_phone"
            >
              {PHONE_DISPLAY}
            </PhoneAction>
            <p className="lf-audit__aside-note">
              9am-9pm Eastern. Call or text Little Fight NYC about urgent support, a
              new website, or a complicated setup. After hours, leave a message and we will follow up.
            </p>

            <p className="lf-audit__aside-label lf-audit__aside-label--next">
              What happens next
            </p>
            <TimelineStrip
              vertical
              className="lf-audit__next"
              label="What happens after you send your message"
              summary="We read what is happening and reply with a clear next step."
              beats={[
                { label: "Send your message" },
                { label: "We read what is happening", sub: "9am-9pm ET", marker: true },
                { label: "Clear next step", sub: "Free consultation" },
              ]}
            />
            <details className="lf-audit__example" data-lf-first-look-example="hair-by-rachel-charles">
              <summary>See a first-look example</summary>
              <div className="lf-audit__example-content">
                <p className="lf-audit__example-label">Public work example</p>
                <h2 id={exampleTitleId}>Keep the booking system. Make the path clearer.</h2>
                <p className="lf-audit__example-lead">
                  Hair By Rachel kept Square Appointments. The website explains the work and services, then sends a ready visitor to book.
                </p>
                <dl className="lf-audit__example-steps">
                  <div>
                    <dt>Keep</dt>
                    <dd>Square continued to manage availability.</dd>
                  </div>
                  <div>
                    <dt>Clarify</dt>
                    <dd>The site gave new clients a clear view of Rachel’s work and services.</dd>
                  </div>
                  <div>
                    <dt>Hand off</dt>
                    <dd>The booking step led into the calendar clients already knew.</dd>
                  </div>
                </dl>
                <p className="lf-audit__example-close">
                  A first look puts the first useful decision in writing. Paid scope stays separate.
                </p>
                <Link to="/case-studies/hair-by-rachel-charles/">Read Rachel’s public case study</Link>
              </div>
            </details>
          </aside>
        </div>
      </section>
      <div className="lf-audit__questions">
        <FaqList title="Questions before you send" items={inquiryCopy.faq ?? techAuditContent.faq} />
      </div>
    </>
  );
}

/** The ordinary route has no island-specific configuration. */
export default function TechAuditRoute() {
  return <TechAudit />;
}
