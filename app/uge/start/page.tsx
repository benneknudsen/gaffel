// Week start page (/uge/start): server component. The intro is static markup
// ported verbatim from design/reference/ugestart.html's phead section; the
// deterministic seed week (46, new) is handed to the client island so server
// and first client render match.

import type { Metadata } from 'next';
import type { CSSProperties } from 'react';
import { WeekStartView } from '@/components/week-start-view';
import { seedWeek, setup0 } from '@/lib/gaffel-state';

export const metadata: Metadata = {
  title: '🐴 gaffel.',
  description: 'Ugen starter her — fire trin til fire retter.',
};

function cssVars(obj: Record<string, string | number>): CSSProperties {
  return obj as CSSProperties;
}

function WeekStartIntro() {
  return (
    <section className="phead intro" aria-labelledby="pTitle">
      <p className="label fade" style={cssVars({ '--i': 0 })}>
        Ugestart · fire trin
      </p>
      <h1 className="phead__title" id="pTitle">
        <span className="mask" style={cssVars({ '--i': 1 })}>
          <span>Ny uge,</span>
        </span>
        <span className="mask" style={cssVars({ '--i': 2 })}>
          <span>nye aviser.</span>
        </span>
      </h1>
      <p className="phead__lead fade" style={cssVars({ '--i': 4 })}>
        Vælg aftener og butikker. gaffel bruger de tilbud, du har hentet ind, og foreslår fire retter — intet er låst,
        før du siger til.
      </p>
    </section>
  );
}

export default function Page() {
  return (
    <main id="main">
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      <WeekStartIntro />
      <WeekStartView seedSetup={setup0()} seed46={seedWeek(46, setup0())} seed={seedWeek(46, setup0())} />
    </main>
  );
}
