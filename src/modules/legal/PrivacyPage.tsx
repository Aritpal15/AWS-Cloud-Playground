import { LegalLayout } from './LegalLayout';
import { PRIVACY_POLICY } from './legal-content';

/**
 * The privacy policy route.
 *
 * All wording lives in `legal-content.ts`; this file exists so the route has a
 * default export to lazy-load and so the two policies stay symmetrical.
 */
export default function PrivacyPage(): React.JSX.Element {
  return (
    <LegalLayout
      document={PRIVACY_POLICY}
      related={{ label: 'Read the terms and conditions', href: '/terms' }}
    />
  );
}
