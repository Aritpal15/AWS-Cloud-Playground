import { LegalLayout } from './LegalLayout';
import { TERMS_AND_CONDITIONS } from './legal-content';

/**
 * The terms and conditions route.
 *
 * All wording lives in `legal-content.ts`; this file exists so the route has a
 * default export to lazy-load and so the two policies stay symmetrical.
 */
export default function TermsPage(): React.JSX.Element {
  return (
    <LegalLayout
      document={TERMS_AND_CONDITIONS}
      related={{ label: 'Read the privacy policy', href: '/privacy' }}
    />
  );
}
