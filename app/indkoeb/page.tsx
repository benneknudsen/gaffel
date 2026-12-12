// Shopping page (/indkoeb): server component. The intro is static markup
// ported verbatim from design/reference/shopping.html; the deterministic
// seed week (45) is handed to the client island so server and first client
// render match.

import type { Metadata } from 'next';
import type { CSSProperties } from 'react';
import { ShoppingView } from '@/components/shopping-view';
import { seedWeek, setup0 } from '@/lib/gaffel-state';

export const metadata: Metadata = {
  title: '🐴 gaffel.',
  description: 'Kurven, hylde for hylde — uden at glemme noget.',
};

function cssVars(obj: Record<string, string | number>): CSSProperties {
  return obj as CSSProperties;
}

function ShoppingIntro() {
  return (
    <section className="phead intro" aria-labelledby="pTitle">
      <p className="label fade" style={cssVars({ '--i': 0 })}>
        <span data-bind="week">Uge 45</span> · indkøb &amp; kvittering
      </p>
      <h1 className="phead__title" id="pTitle">
        <span className="mask" style={cssVars({ '--i': 1 })}>
          <span>Kurven, hylde</span>
        </span>
        <span className="mask" style={cssVars({ '--i': 2 })}>
          <span>for hylde.</span>
        </span>
      </h1>
      <p className="phead__lead fade" style={cssVars({ '--i': 4 })}>
        Kryds af, mens du går gennem butikken. Når bonen er scannet, deler gaffel den i madplan og alt det andet.
      </p>
    </section>
  );
}

export default function Page() {
  return (
    <main id="main">
      <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      <ShoppingIntro />
      <ShoppingView seed={seedWeek(45, setup0())} />
    </main>
  );
}
