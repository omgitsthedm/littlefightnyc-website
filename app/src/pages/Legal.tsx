import PageHero from "@/components/editorial/PageHero";
import { Scale } from "lucide-react";
import EditorialBody from "@/components/editorial/EditorialBody";
import QuietContact from "@/components/editorial/QuietContact";
import { openConsentPreferences } from "@/lib/consent";

export default function Legal() {
  return (
    <>
      <PageHero
        eyebrow="Privacy and Terms"
        icon={Scale}
        title={
          <>
            Privacy and terms,{" "}
            <br />
            <span className="lf-em">plain.</span>
          </>
        }
        dek="We collect only what we need to understand the problem, agree on work before quoting it, check what is working, and use safer ways to access accounts."
        action={false}
      />

      <section className="lf-content-section">
        <div className="lf-content-grid">
          <article className="lf-content-tile lf-content-tile--reading lf-content-tile--quiet">
            <EditorialBody wide>
            <h2 id="privacy">What forms collect</h2>
            <p>
              The website form and contact pages may collect your name, business
              name, contact information, follow-up preference, and a plain
              description of the issue. That is the minimum needed to reply
              usefully.
            </p>
            <h2>Who receives a form submission</h2>
            <p>
              Forms on this site are handled by Netlify, which hosts the site
              and stores each submission so Little Fight can read and reply to
              it. Review Netlify’s <a href="https://www.netlify.com/privacy/" target="_blank" rel="noreferrer">privacy policy</a> for its handling details.
              Little Fight does not sell form submissions or use them for advertising.
            </p>
            <p>
              The{" "}
              <a href="/examples/audit/">Website Audit Lab</a> is a separate
              tool with its own data flow — it takes a website address and an
              email address, and involves services this page does not cover.{" "}
              <a href="/examples/audit/privacy/">
                What the Audit Lab collects
              </a>{" "}
              is written out separately.
            </p>
            <h2>Analytics</h2>
            <p>
              Read <a href="https://business.safety.google/privacy/" target="_blank" rel="noreferrer">how Google processes personal information</a>, including cookies, identifiers, and IP addresses.
            </p>
            <p>
              Little Fight NYC uses Google Analytics to see which pages are useful and which contact paths work, and Microsoft Clarity heatmaps and session recordings to see where a page confuses people. Clarity masks what you type into forms and search. Through Clarity, Microsoft collects or receives personal data from this site, using cookies and similar technology, to provide Clarity and Microsoft Advertising. The TikTok Pixel is not active on this site. See Google’s <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">privacy policy</a> and Microsoft’s <a href="https://privacy.microsoft.com/en-us/privacystatement" target="_blank" rel="noreferrer">privacy statement</a> for how each company handles data.
            </p>
            <p>
              These tools may record page views, approximate device/browser
              details, referral information, and events such as phone clicks,
              email clicks, website-form or contact button clicks, and form
              submits. Little Fight uses this information for measurement,
              reporting, and improving marketing, not to sell personal
              information.
            </p>
            <h2>Facebook and Instagram measurement</h2>
            <p>
              If you choose “Allow visits + Meta,” the Meta Pixel and Meta’s web Conversions API connection share public
              page views, contact clicks, inquiry starts, and confirmed form
              completions with Meta. It uses browser identifiers such as _fbp
              and _fbc, device information, IP address, and approved referral
              labels to measure which social visits lead to inquiries. This
              does not tell us the identity of every visitor or person who clicks.
            </p>
            <p>
              We do not send form answers, names, email addresses, phone numbers,
              or private report links to Meta. Automatic advanced matching and
              automatic event collection are off. Meta may associate activity
              with its accounts and use it for personalized content and ads,
              under its <a href="https://www.facebook.com/privacy/policy/" target="_blank" rel="noreferrer">privacy policy</a>.
              You can manage Meta’s use in its “Activity from other businesses” settings.
            </p>
            <h2>Google Ads measurement</h2>
            <p>
              “Allow visits + Google Ads” lets Google Analytics share inquiry
              completion events with our linked Google Ads account. Approved
              campaign labels and Google click identifiers help connect an ad
              click with a later inquiry. Google may use first-party advertising
              cookies such as _gcl and _gac for this measurement. We do not send
              your form answers or contact details, upload customer lists, or
              enable Google ad personalization or remarketing.
            </p>
            <h2>Cookies, pixels, and opt-outs</h2>
            <p>
              Visit counting (Google Analytics and Microsoft Clarity) stays off until you choose “Allow visit counting.” “Essential only” keeps it off and the site still works. Google Ads and Meta each need their own explicit permission; allowing one does not grant permission to the other. An existing permission for the other service stays as you set it. “Allow visit counting” turns both advertising choices off. Global Privacy Control keeps visit counting and both advertising choices off. Withdrawing a permission stops that measurement and removes the corresponding first-party cookies; it does not erase data already received by a service. Turning off visit counting stops Clarity and removes its _clck and _clsk cookies from this site. When Clarity loads, Microsoft also sets its own cookies, such as MUID, on Microsoft’s domains; this site cannot remove those, but you can clear them in your browser settings. You can change your choice at any time using the footer or the button below.
            </p>
            <p>
              <button type="button" className="lf-privacy-choice" onClick={openConsentPreferences}>
                Review analytics choices
              </button>
            </p>
            <h2>What not to send</h2>
            <p>
              Do not send passwords, recovery codes, secret developer keys, credit card
              numbers, bank details, protected health information, or private
              customer data through any public form on this site.
            </p>
            <h2 id="terms">Work and scope</h2>
            <p>
              What we will do, what it costs, what access is needed, and when
              it happens are confirmed in writing before work begins. If
              anything changes, we write it down and agree before work continues.
            </p>
            <h2>Safe account access</h2>
            <p>
              If access to a website, domain, payment tool, booking system, or
              business account is required, Little Fight shows you a safer way
              to give access instead of asking for credentials over a public form, email, or
              text thread.
            </p>
            <h2>Privacy questions</h2>
            <p>
              For privacy questions or requests, email Little Fight at
              {" "}<a href="mailto:hello@littlefightnyc.com">hello@littlefightnyc.com</a>.
            </p>
            </EditorialBody>
          </article>
        </div>
      </section>

      <QuietContact />
    </>
  );
}
