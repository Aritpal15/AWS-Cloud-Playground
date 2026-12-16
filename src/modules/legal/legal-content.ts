/**
 * Legal copy, as data.
 *
 * Both policies are authored here and rendered by `LegalLayout`, so the wording
 * lives in one place and the layout stays reusable. The rules for this file:
 *
 *  1. Every claim must be true of the code in this repository. Where a fact is
 *     owned by a constant — the licence, the version, the repository URL, a
 *     storage key — it is imported rather than retyped, so a rename in the code
 *     renames it here too.
 *  2. Where a claim cannot be made by the application at all (what a hosting
 *     provider logs), it is attributed to the provider in plain words instead of
 *     being quietly assumed.
 *  3. Where only the operator can supply a fact (governing law), the gap is
 *     marked as a placeholder rather than filled with an invented jurisdiction.
 */
import { APP, SAFETY_NOTICE, SIMULATED_ACCOUNT, STORAGE_KEYS } from '@lib/constants';
import { scopedKey } from '@lib/storage';

/** The date this copy was written and last checked against the code. */
export const LEGAL_LAST_UPDATED = {
  iso: '2026-12-09',
  label: '9 December 2026',
} as const;

/**
 * The storage keys exactly as `src/lib/storage.ts` builds them.
 *
 * `scopedKey` is the single source of truth for the `acp:v1:` prefix; using it
 * here means the policy cannot drift from the namespace it describes.
 */
export const LEGAL_STORAGE_KEYS = {
  preferences: scopedKey(STORAGE_KEYS.preferences),
  bookmarks: scopedKey(STORAGE_KEYS.bookmarks),
  progress: scopedKey(STORAGE_KEYS.progress),
  savedSimulations: scopedKey(STORAGE_KEYS.savedSimulationIndex),
  savedSimulation: scopedKey(STORAGE_KEYS.savedSimulation('<id>')),
} as const;

/** The two names the namespace reserves but this build never writes. */
export const LEGAL_RESERVED_KEYS = {
  scenarioAttempt: scopedKey(STORAGE_KEYS.scenarioAttempt('<scenarioId>')),
  onboardingSeen: scopedKey(STORAGE_KEYS.onboardingSeen),
} as const;

export interface LegalLink {
  readonly label: string;
  readonly href: string;
}

/** A mono identifier (a key, a field) and the sentence that explains it. */
export interface LegalEntry {
  readonly term: string;
  readonly detail: string;
}

export interface LegalSection {
  readonly id: string;
  readonly title: string;
  readonly paragraphs: readonly string[];
  /** Identifier/value pairs, rendered on hairlines with the term in mono. */
  readonly entries?: readonly LegalEntry[];
  readonly list?: readonly string[];
  readonly links?: readonly LegalLink[];
}

export interface LegalDocument {
  readonly title: string;
  /** One line, under the heading. Says what the page covers, not how it feels. */
  readonly summary: string;
  readonly effective: { readonly iso: string; readonly label: string };
  readonly sections: readonly LegalSection[];
}

/* -------------------------------------------------------------------------- */
/* Privacy policy                                                             */
/* -------------------------------------------------------------------------- */

export const PRIVACY_POLICY: LegalDocument = {
  title: 'Privacy policy',
  summary:
    'This application stores a handful of values in your own browser and transmits none of them. This page lists every key, says what each one holds, and shows how to delete it.',
  effective: LEGAL_LAST_UPDATED,
  sections: [
    {
      id: 'who-operates-this-site',
      title: 'Who operates this site',
      paragraphs: [
        `${APP.name} is an open-source application released under the MIT licence. The copy you are reading is served by whoever deployed it: either the project's own maintainers or a third party running their own build. In this policy, "the operator" means that deployer, and "the application" means this website.`,
        `The project publishes no email address, no postal address and no support desk, because there is no company behind it and inventing a contact route would be worse than admitting there is none. The one channel that exists is the issue tracker on the project's repository, which is public and where a privacy question can be asked, read and answered.`,
        'If someone other than the project maintainers deployed this build, they are the operator for your visit, and their own notice — not this page — describes anything their infrastructure does.',
      ],
      links: [
        { label: 'Ask a privacy question in the project issue tracker', href: APP.repositoryUrl },
      ],
    },
    {
      id: 'what-this-application-is',
      title: 'What this application is',
      paragraphs: [
        'This is a static website. The pages, styles and scripts are fetched once from the host and then run inside your tab: the simulators, the network diagram, the evaluation engine and the scenario scoring all execute locally on your own machine.',
        'It has no backend of its own, no account system and no database. There is no sign-in, no profile, no session and therefore no way for the application to recognise you: it creates no identifier of any kind, and it never sends a request to an AWS endpoint or to anywhere else. A Playwright test in the repository asserts exactly that — it loads the studio and fails if a single request leaves the page origin.',
        'Because of that, this policy is short by nature. Almost everything a privacy notice usually has to disclose is absent here not by promise but by construction: there is no server to disclose it about.',
      ],
    },
    {
      id: 'what-is-stored',
      title: 'What is stored, and where',
      paragraphs: [
        'The application saves a small amount of data so that your workspace survives a reload. It is written to this browser only, into localStorage, under the prefix `acp:v1:`, and it stays there. Nothing is uploaded, synced, backed up by the application or visible to anyone else, on any device you are not using.',
        'This build writes five keys. That is the complete list:',
      ],
      entries: [
        {
          term: LEGAL_STORAGE_KEYS.preferences,
          detail:
            'Your simulated region, your motion and density choices, and whether the evaluation rail opens expanded. A few dozen bytes.',
        },
        {
          term: LEGAL_STORAGE_KEYS.bookmarks,
          detail: 'The ids of the service-library entries you bookmarked, and nothing else.',
        },
        {
          term: LEGAL_STORAGE_KEYS.progress,
          detail:
            'The consoles and library entries you opened and when, how many times each console was opened, how many key concepts you marked as understood per service, and the best score plus completion time for each scenario you finished.',
        },
        {
          term: LEGAL_STORAGE_KEYS.savedSimulations,
          detail:
            'The index of your saved configurations: name, simulator id, schema version and timestamps. The configuration itself is not in this record.',
        },
        {
          term: LEGAL_STORAGE_KEYS.savedSimulation,
          detail:
            'One record per saved configuration, holding the console state you built. This is the only key that can hold text you typed: a bucket name, an instance name, a tag, a policy document, a CIDR, a listener rule.',
        },
      ],
      list: [
        'The storage layer also contains an IndexedDB path, built on `idb-keyval` and namespaced the same way, for documents too large for localStorage. This build does not write to it: every key above is in localStorage.',
        `The namespace additionally reserves \`${LEGAL_RESERVED_KEYS.scenarioAttempt}\` and \`${LEGAL_RESERVED_KEYS.onboardingSeen}\`. This build writes neither. If a later version starts writing them, it will list them here and move the effective date.`,
        'None of this is personal data in any ordinary sense. The one caveat worth stating: a saved configuration contains whatever names you typed into it, so treat a saved simulation the way you would treat any other scratch note you keep on your own disk.',
      ],
    },
    {
      id: 'what-is-not-collected',
      title: 'What this application does not do',
      paragraphs: [
        'The list below is not a promise of good behaviour, it is a description of the code. None of these mechanisms exists in this build.',
      ],
      list: [
        'No cookies. Not one, and not even a session cookie: nothing in the source writes to `document.cookie`.',
        'No analytics, no tag manager, no advertising, no A/B testing and no third-party script of any kind. The page loads no script from a domain other than its own.',
        'No accounts, sign-ups, passwords, newsletters or email capture. There is no form on this site whose contents are sent anywhere.',
        'No fonts, icons, images or stylesheets from a CDN. The typefaces ship inside the build and are served from the same origin as the page.',
        'No IP-address logging by the application itself. It has no server to log to, and no code path that records a network detail about you.',
        'No fingerprinting, no device or advertising identifiers, no hashed identifiers, no cross-site tracking, and no sale or sharing of data, because there is no data to sell or share.',
        'No AWS credentials, access keys, session tokens or account numbers are requested at any point. The account shown in the interface is a fixed, fictional placeholder.',
      ],
    },
    {
      id: 'hosting-logs',
      title: 'What the hosting provider may still see',
      paragraphs: [
        'The application sets no cookies and sends no telemetry, but it does not run the servers it is served from. Whoever hosts it — or a content delivery network in front of it — can keep ordinary web server access logs: the IP address that requested a file, the time, the path, the user agent and the referrer. That logging happens below this code, before a line of the application runs, and nothing here can switch it off.',
        'This page cannot tell you which provider that is, which region it logs to, or how long those logs are kept. That depends on the operator’s infrastructure and their own privacy notice, and that notice is the document to read for it. What can be stated from inside the application is the part the application controls: it puts no cookies on your browser, and after the page has loaded it makes no request of its own.',
      ],
    },
    {
      id: 'your-control',
      title: 'Your data, and how to remove it',
      paragraphs: [
        'Because nothing is transmitted, there is no server-side copy to delete and no request to make: you hold the only copy. Deletion is immediate and permanent, and there is no backup, so a configuration you delete cannot be restored by the operator or by anyone else. There are three ways to remove it.',
      ],
      list: [
        'In the studio: My Workspace, then Reset all local data. It overwrites every key listed above with null and restores the defaults, and it shows what it is about to delete before it deletes it.',
        'One record at a time: delete an individual saved simulation, remove a bookmark, or set a preference back to its default in My Workspace.',
        'In the browser: clear site data for this origin, or remove the localStorage entries prefixed `acp:v1:`, from the browser’s developer tools. This route also works when the application itself will not load.',
      ],
    },
    {
      id: 'where-the-law-is-concerned',
      title: 'Where the law is concerned',
      paragraphs: [
        'The application processes nothing on a server, so most of what data-protection law regulates has no subject here: there is no processing by an operator, no recipient of your data, no international transfer and no profiling.',
        'To the extent that writing values into your own browser is treated as processing at all, it has exactly one purpose — keeping the workspace you are building between page loads — and it ends when you delete the values. You can withdraw at any time, and the section above says how, with no request to file and no form to submit.',
        'There is no consent flow on this site, because there is nothing in the application to consent to: no cookie is set and nothing is transmitted. If the operator of this particular deployment wants to add one for their own infrastructure, that is their decision, and their notice is where it belongs.',
      ],
    },
    {
      id: 'childrens-privacy',
      title: 'Children’s privacy',
      paragraphs: [
        'The site is not directed at children, and it collects no personal data from anyone of any age. There is no account, no profile and no message channel, so there is nothing a child could submit and nothing for a parent to ask a server to delete.',
        'The only thing a child can create here is a simulation stored in the browser they are using, and the previous section explains how to delete it.',
      ],
    },
    {
      id: 'international-users',
      title: 'If you are outside the operator’s country',
      paragraphs: [
        'There is no transfer of personal data across borders, because there is no transmission: every value stays in the browser you are using, wherever that browser happens to be, and it is never received by the operator.',
        'Loading the page does fetch files from the operator’s host, which is the same request any website receives. What that host may record is described under “What the hosting provider may still see”.',
      ],
    },
    {
      id: 'security',
      title: 'How the stored data is protected, and its limit',
      paragraphs: [
        'Every value read back from storage is validated against a schema before it reaches the interface, so a corrupt, stale or tampered record falls back to a default instead of being rendered. Storage that refuses to work — a private window, a disabled store, an exhausted quota — degrades to an in-memory copy so the studio keeps running, and the interface says so when a write is rejected.',
        'The honest limitation: the stored data is not encrypted at rest, it is protected by the browser’s same-origin rule and nothing else, and anything already executing on your machine — a malicious browser extension, another script on the same origin — can read it. Do not paste secrets into a resource name. There is no password guarding the workspace, because there is no account to guard.',
        'None of this is a security boundary around your AWS account. The studio holds no credentials, has no network path and no permission to touch one; nothing it does can change a real resource, which is also why its results are a model rather than a report.',
      ],
    },
    {
      id: 'changes-to-this-policy',
      title: 'Changes to this policy',
      paragraphs: [
        'This policy is versioned with the application. When the storage keys, the third-party requests or the handling of data change, this page changes with it and the effective date moves. Because the source is public, the edit is readable as a diff in the repository history rather than taken on trust from a changelog.',
        'If a later version were to add an account, analytics or any outbound request, it would have to say so here, in these sections, before it shipped. A build that does any of those things and still serves this text would be misrepresenting itself, and the repository is where that claim can be checked.',
      ],
    },
    {
      id: 'effective-date',
      title: 'Effective date',
      paragraphs: [
        `This policy is effective ${LEGAL_LAST_UPDATED.label} and describes version ${APP.version} of the application.`,
        'It is the complete privacy statement for this site: there is no cookie banner, no sub-policy and no separate notice that adds to it or qualifies it.',
      ],
    },
  ],
};

/* -------------------------------------------------------------------------- */
/* Terms and conditions                                                       */
/* -------------------------------------------------------------------------- */

export const TERMS_AND_CONDITIONS: LegalDocument = {
  title: 'Terms and conditions',
  summary:
    'An educational model, provided as it is, with no warranty and no liability. The code is MIT licensed; the AWS names belong to Amazon.',
  effective: LEGAL_LAST_UPDATED,
  sections: [
    {
      id: 'what-this-covers',
      title: 'What these terms cover',
      paragraphs: [
        `These terms cover your use of ${APP.name} — the application — as served by the operator, defined in the privacy policy. By using the site you accept them. If you do not accept them, stop using the site: there is nothing to cancel, no account to close and no data to request the deletion of, because nothing was ever sent anywhere.`,
        'The privacy policy is part of these terms. It describes what the application stores in your browser, which is the only place it stores anything.',
      ],
    },
    {
      id: 'acceptable-use',
      title: 'Acceptable use',
      paragraphs: [
        'Use the studio to learn, to teach, to revise for a certification exam, or to rehearse a design decision before you take it to a real account. Keep one habit: treat what it reports as a model’s opinion, and verify anything you are about to do in production.',
        'While using it, do not:',
      ],
      list: [
        'Present its output as evidence that a real AWS account is configured safely. It is not a scan, an audit or a compliance check, and it never contacts an account.',
        'Paste real credentials, access keys, session tokens, account identifiers or customer data into any field. There is no reason to, and locally stored values are not encrypted.',
        'Attack, probe or deliberately overload the host, or try to exhaust its bandwidth or storage quota.',
        'Modify this deployment to misrepresent the project — for example by removing the simulation notice, or by presenting a changed build as the official one. The MIT licence lets you fork this; it does not let you speak for the maintainers.',
        'Use the site in a way that breaks the law where you are.',
      ],
    },
    {
      id: 'educational-purpose',
      title: 'It is a simulation, and it can be wrong',
      paragraphs: [
        `Every console here is an authored model of how a service behaves. It creates no resources, calls no AWS API, uses no credentials and costs nothing. The account shown in the interface — ${SIMULATED_ACCOUNT.id}, alias ${SIMULATED_ACCOUNT.alias} — is fictional, and so is every resource id, ARN and address derived from it.`,
        `The studio states the same limit in its own interface: “${SAFETY_NOTICE}”`,
        'The model is deliberately selective. It reproduces the decision boundaries that teach the service — which rule matched, which route was chosen, why a health check failed, why a policy denied a call — and simplifies or omits the rest: the full API surface, quotas, eventual consistency, regional variation, control-plane behaviour and change over time.',
        'So a result here can be wrong in the way an educational model is wrong: plausible, well-argued, and not a fact about AWS. It is not a substitute for the AWS documentation, for a change-management or security review, or for professional advice. Before you change a production account, read the service documentation and test in a sandbox you own.',
        'Cost figures come from flat rate tables written into the source, taken from published us-east-1 list prices at the time of writing, with the free tier ignored and request volumes stated as assumptions. They are estimates of a bill, not a quote, and they will drift as AWS prices change.',
      ],
    },
    {
      id: 'no-warranty',
      title: 'No warranty',
      paragraphs: [
        'The application is provided “as is”, without warranty of any kind, express or implied, including the warranties of merchantability, fitness for a particular purpose, accuracy and non-infringement. That is the same disclaimer the MIT licence carries, and it covers the written content and the simulation model as well as the code.',
        'There is no service level, no uptime commitment and no support obligation. The site may be unavailable, may change without notice, and may stop being hosted at all. Nothing here obliges the operator to keep it online or to answer a question about it.',
      ],
    },
    {
      id: 'limitation-of-liability',
      title: 'Limitation of liability',
      paragraphs: [
        'To the fullest extent the law allows, the operator and the project’s contributors are not liable for any indirect, incidental, special, consequential or punitive damages, or for any loss of data, profit, revenue, goodwill or cloud spend, arising from your use of the site or your reliance on anything it reports.',
        'Where liability cannot be excluded by law, it is limited to the amount you paid to use the site, which is nothing. Nothing in these terms limits liability for fraud or for any other liability that cannot lawfully be limited.',
      ],
    },
    {
      id: 'licence',
      title: 'The licence, and what it does not grant',
      paragraphs: [
        `The source code and written content of this project are released under the ${APP.license} licence; the full text sits in the \`LICENSE\` file at the repository root. In short, it grants you the right to use, copy, modify, merge, publish, distribute, sublicense and sell copies of the software, provided the copyright notice and permission notice travel with it.`,
        'It does not grant you the AWS name or any AWS service name, the project’s name or marks, or any endorsement. It comes with no warranty, as set out above. It gives you no right to anyone else’s data, because the application holds none. And it does not transfer responsibility: if you change this build and deploy it, the result is yours, not the maintainers’.',
        'The licence governs the code. These terms govern your use of this deployed site. Where someone else deploys a fork, their terms govern that deployment, not these.',
      ],
    },
    {
      id: 'intellectual-property',
      title: 'Names, marks and attribution',
      paragraphs: [
        'AWS, Amazon Web Services and the names of the services simulated here — Amazon S3, Amazon EC2, Amazon VPC, AWS Identity and Access Management, Elastic Load Balancing and others — are trademarks of Amazon.com, Inc. or its affiliates. They are used only to name what is being described, in an educational context, and no other right to them is claimed.',
        `This project is not affiliated with, endorsed by, sponsored by or approved by Amazon Web Services or any of its affiliates. It is an independent teaching tool. ${APP.name} is not an AWS product, and the service glyphs drawn in the interface are original single-colour marks rather than AWS logos.`,
        'Everything else — the written content, the simulation model, the visual design and the interface — is the work of the project’s contributors, covered by the licence described above.',
      ],
    },
    {
      id: 'third-party-links',
      title: 'Links to other sites',
      paragraphs: [
        'The interface links to the AWS documentation and to the project’s repository. Those sites are governed by their own terms and their own privacy notices, and this project has no control over what they do with a visit. A link is a convenience, not an endorsement, and following one leaves this application — after which these terms no longer describe what happens.',
      ],
    },
    {
      id: 'your-local-data',
      title: 'Your local data, and its deletion',
      paragraphs: [
        'The application stores what you build in your own browser, under keys prefixed `acp:v1:`, and transmits none of it. Custody of that data is yours: it is not encrypted, not backed up, and clearing site data deletes it permanently. The privacy policy lists every key and every way to remove them.',
        'If you deploy this application for other people, you become the operator for their visits. The stored configurations on their machines are theirs, but the hosting, the access logs and any terms or notices you add are yours to disclose.',
      ],
    },
    {
      id: 'changes-to-these-terms',
      title: 'Changes to these terms',
      paragraphs: [
        'These terms move with the application. When its behaviour, its licence or the legal wording changes, this page changes with it and the effective date below moves. Continuing to use the site after a change means you accept the version published at the time.',
        'The history is public: every revision is in the repository, so a change can be read as a diff rather than taken on trust.',
      ],
    },
    {
      id: 'governing-law',
      title: 'Governing law — operator to complete',
      paragraphs: [
        'This section is deliberately unfinished and must be completed by whoever deploys this build. A jurisdiction cannot be chosen by software, and inventing one here would be worse than leaving the gap visible.',
        'Until it is completed, no choice of law is made by this document, and nothing in it should be read as one. If you are deploying this build, replace both placeholders before you publish it.',
      ],
      list: [
        'Placeholder for the operator: the law that governs these terms, and the courts that hear disputes about them.',
        'Placeholder for the operator: the route for legal notices — the repository issue tracker unless the operator publishes a different one.',
      ],
      links: [{ label: 'Contact the project through its issue tracker', href: APP.repositoryUrl }],
    },
    {
      id: 'effective-date',
      title: 'Effective date',
      paragraphs: [
        `These terms are effective ${LEGAL_LAST_UPDATED.label} and describe version ${APP.version} of the application.`,
      ],
    },
  ],
};
