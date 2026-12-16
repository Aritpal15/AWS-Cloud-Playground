import { HeroSection } from './sections/HeroSection';
import { PremiseSection } from './sections/PremiseSection';
import { TraceSection } from './sections/TraceSection';
import { ConsolesSection } from './sections/ConsolesSection';
import { ScenariosSection } from './sections/ScenariosSection';
import { ClosingSection } from './sections/ClosingSection';

/**
 * Explore: one continuous vertical journey.
 *
 * Each section has its own character — a rendered atmosphere, an editorial
 * premise, a technical anatomy, a ledger, an incident — while sharing the tokens,
 * the grid and the altitude strip. Scrolling is the only required interaction.
 */
export default function ExplorePage(): React.JSX.Element {
  return (
    <div>
      <HeroSection />
      <PremiseSection />
      <TraceSection />
      <ConsolesSection />
      <ScenariosSection />
      <ClosingSection />
    </div>
  );
}
