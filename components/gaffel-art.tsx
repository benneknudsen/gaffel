// Dish motifs rendered from the dish name (never the slot), plus the static empty-plate SVG.
// Server component: no client state, stroke styling comes from .dish__art svg in globals.css.

import { artFor } from '../lib/gaffel-art';

export function DishArt({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true" dangerouslySetInnerHTML={{ __html: artFor(name) }} />
  );
}

/* Static plate ported from staticSvgMarkup() in design/reference/assets/gaffel-plate.js. */
export function EmptyPlateSvg() {
  return (
    <svg className="dishes__plate-svg" viewBox="0 0 360 270" aria-hidden="true" focusable="false">
      <ellipse cx="186" cy="184" rx="134" ry="62" fill="var(--espresso)" fillOpacity="0.12" />
      <ellipse cx="184" cy="181" rx="112" ry="50" fill="var(--espresso)" fillOpacity="0.10" />
      <ellipse cx="180" cy="166" rx="132" ry="62" fill="var(--chalk)" stroke="var(--ink-2)" strokeOpacity="0.28" strokeWidth="1.5" />
      <ellipse cx="180" cy="160" rx="128" ry="58" fill="var(--paper)" />
      <ellipse cx="180" cy="160" rx="115" ry="51" fill="none" stroke="var(--terra)" strokeWidth="2.5" strokeOpacity="0.88" />
      <ellipse cx="180" cy="162" rx="94" ry="41" fill="var(--chalk)" fillOpacity="0.55" />
      <g transform="translate(108 54)">
        <polygon points="2,98 24,108 24,42 4,34" fill="var(--chalk)" stroke="var(--ink-2)" strokeOpacity="0.22" strokeWidth="0.9" />
        <polygon points="2,98 24,108 24,42 4,34" fill="var(--ink-2)" fillOpacity="0.08" />
        <polygon points="24,108 52,99 50,34 24,42" fill="var(--chalk)" stroke="var(--ink-2)" strokeOpacity="0.22" strokeWidth="0.9" />
        <polygon points="2.6,77 24,86 24,108 2,98" fill="var(--blue)" />
        <polygon points="2.6,77 24,86 24,108 2,98" fill="var(--espresso)" fillOpacity="0.22" />
        <polygon points="24,86 51.4,77 52,99 24,108" fill="var(--blue)" />
        <polygon points="24,86 51.4,77 52,99 24,108" fill="var(--espresso)" fillOpacity="0.10" />
        <line x1="24" y1="82.5" x2="51.2" y2="73.5" stroke="var(--blue)" strokeWidth="1.2" strokeOpacity="0.72" />
        <polygon points="28,48 46.5,42.5 47.2,69 28,75" fill="var(--paper)" stroke="var(--blue-tint)" strokeWidth="0.9" />
        <line x1="31.5" y1="54.5" x2="43.5" y2="50.8" stroke="var(--blue)" strokeWidth="1.3" strokeOpacity="0.55" strokeLinecap="round" />
        <line x1="31.5" y1="59.5" x2="40.5" y2="56.8" stroke="var(--ink-2)" strokeWidth="1" strokeOpacity="0.35" strokeLinecap="round" />
        <polygon points="4,34 14,14 24,42" fill="var(--chalk)" stroke="var(--ink-2)" strokeOpacity="0.22" strokeWidth="0.9" />
        <polygon points="7,35 14,20 21,40.5" fill="var(--ink-2)" fillOpacity="0.11" />
        <polygon points="14,14 40,7 50,34 24,42" fill="var(--paper)" stroke="var(--ink-2)" strokeOpacity="0.22" strokeWidth="0.9" />
        <polygon points="13.5,7.5 39.5,0.8 40,7 14,14" fill="var(--chalk)" stroke="var(--ink-2)" strokeOpacity="0.28" strokeWidth="0.9" />
        <line x1="14" y1="14" x2="40" y2="7" stroke="var(--ink-2)" strokeOpacity="0.24" strokeWidth="1" />
      </g>
      <g transform="rotate(-19 188 148)">
        <rect x="122" y="138" width="66" height="17" rx="8" fill="var(--paper)" stroke="var(--sage-tint)" strokeWidth="1.5" />
        <path d="M184 138 L244 130 L248 142 L186 149 Z" fill="var(--sage)" />
        <path d="M184 145 L252 145 L247 157 L184 155 Z" fill="var(--sage)" fillOpacity="0.84" />
        <ellipse cx="122" cy="146.5" rx="4" ry="8" fill="var(--ochre-tint)" />
      </g>
      <g transform="translate(232 134)">
        <ellipse cx="0" cy="4" rx="23" ry="18" fill="var(--terra)" />
        <ellipse cx="-5" cy="0" rx="14" ry="10" fill="var(--clay)" fillOpacity="0.22" />
        <path d="M-8,-10 L0,-5 L8,-11 L3,-3 L10,1 L0,-2 L-9,2 L-3,-4 Z" fill="var(--sage)" />
      </g>
      <g>
        <ellipse cx="132" cy="174" rx="24" ry="16" transform="rotate(-12 132 174)" fill="var(--ochre)" />
        <ellipse cx="126" cy="170" rx="12" ry="6" transform="rotate(-12 126 170)" fill="var(--ochre-tint)" fillOpacity="0.45" />
        <ellipse cx="166" cy="184" rx="19" ry="14" transform="rotate(14 166 184)" fill="var(--ochre-ink)" fillOpacity="0.82" />
        <ellipse cx="163" cy="181" rx="10" ry="5" transform="rotate(14 163 181)" fill="var(--ochre)" fillOpacity="0.55" />
      </g>
      <g fill="var(--ochre-tint)" stroke="var(--ochre)" strokeWidth="1.2">
        <polygon points="202,172 232,163 238,172 208,181" />
        <polygon points="214,183 245,176 250,185 219,192" />
        <polygon points="196,184 224,173 229,182 201,193" />
      </g>
      <g>
        <path d="M174 166 Q178 158 183 151" fill="none" stroke="var(--sage)" strokeWidth="2" strokeLinecap="round" />
        <path d="M182 152 C173 141 177 128 190 125 C197 136 194 148 182 152 Z" fill="var(--sage)" stroke="var(--espresso)" strokeOpacity="0.14" strokeWidth="0.7" />
        <path d="M183 150 Q186 139 189 128" fill="none" stroke="var(--sage-tint)" strokeWidth="0.9" strokeOpacity="0.65" strokeLinecap="round" />
        <path d="M191 169 Q198 164 205 160" fill="none" stroke="var(--sage)" strokeWidth="1.9" strokeLinecap="round" />
        <path d="M204 160 C209 148 221 146 229 154 C223 165 212 167 204 160 Z" fill="var(--sage)" stroke="var(--espresso)" strokeOpacity="0.14" strokeWidth="0.7" />
        <path d="M206 160 Q216 156 226 154" fill="none" stroke="var(--sage-tint)" strokeWidth="0.9" strokeOpacity="0.65" strokeLinecap="round" />
        <path d="M168 172 Q161 168 155 164" fill="none" stroke="var(--sage)" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M156 165 C144 165 137 156 140 146 C151 147 158 154 156 165 Z" fill="var(--sage)" stroke="var(--espresso)" strokeOpacity="0.14" strokeWidth="0.7" />
        <path d="M155 163 Q148 156 142 149" fill="none" stroke="var(--sage-tint)" strokeWidth="0.9" strokeOpacity="0.65" strokeLinecap="round" />
      </g>
    </svg>
  );
}
