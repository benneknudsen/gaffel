// Cooking mode (full-screen surface), ported from buildCook/paintStep and
// the timer, keyboard and swipe handling in design/reference/opskrift.html
// (lines 857-1137), minus the coach button (out of scope for wave 1).
// Steps are copied to local state at mount, so editing a step only touches
// this session's copy, exactly as in the prototype. Closing navigates to
// viewUrl (the read URL without kok); ?kok=1 stays URL state, so a reload
// re-opens cooking mode.

"use client";

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  allergenNoticeText,
  type RecipeDraft,
} from '@/lib/gaffel-recipe';
import type { Recipe } from '@/lib/gaffel-data';
import type { WeekState } from '@/lib/gaffel-state';
import { CookTimeline } from '@/components/cook-timeline';
import { CookInfoDialog, CookStepEditDialog } from '@/components/ui/cook-dialogs';

interface StepTimer {
  left: number;
  running: boolean;
  endAt: number;
}

/* Icon family shared with the prototype (gaffel.js ICONS): 1.8px rounded line. */
function CookIcon({ name }: { name: 'close' | 'info' | 'prev' | 'next' | 'play' | 'pause' }) {
  let path: ReactNode = null;
  if (name === 'close') path = <path d="M6 6l12 12M18 6L6 18" />;
  else if (name === 'info')
    path = (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5" />
        <path d="M12 8h.01" />
      </>
    );
  else if (name === 'prev') path = <path d="M15 6l-6 6 6 6" />;
  else if (name === 'next') path = <path d="M9 6l6 6-6 6" />;
  else if (name === 'play') path = <path d="M8.5 6.5l9.5 5.5-9.5 5.5V6.5Z" fill="currentColor" />;
  else path = <path d="M9 6.5v11M15 6.5v11" />;
  return (
    <svg
      className="od-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {path}
    </svg>
  );
}

function pad(n: number): string {
  return ('0' + n).slice(-2);
}

function timeText(t: StepTimer): string {
  if (t.left <= 0) return 'Tid!';
  return pad(Math.floor(t.left / 60)) + ':' + pad(t.left % 60);
}

export function CookView({
  rec,
  draft,
  kidName,
  minutes,
  provenance,
  viewUrl,
  weekState,
}: {
  rec: Recipe;
  draft: RecipeDraft;
  kidName: string;
  minutes: number;
  provenance: string;
  viewUrl: string;
  weekState: WeekState;
}) {
  const [steps, setSteps] = useState(() => draft.steps.map((s) => ({ ...s })));
  const [timers] = useState<Record<number, StepTimer>>(() =>
    Object.fromEntries(
      draft.steps.map((s, i) => [i, { left: Number(s.timerSec) || 0, running: false, endAt: 0 }]),
    ),
  );
  const [curStep, setCurStep] = useState(0);
  const [live, setLive] = useState(() => 'Trin 1 af ' + draft.steps.length);
  const [infoOpen, setInfoOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  // Rerender tick for the countdown paint; the timers themselves live in a
  // ref-like stable object (paintCount in the prototype writes the DOM node).
  const [, setTickVersion] = useState(0);

  const closeRef = useRef<HTMLAnchorElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const curStepRef = useRef(0);
  const focusTitleRef = useRef(false);
  const touchRef = useRef<{ x: number; y: number } | null>(null);

  const n = steps.length;
  const step = steps[curStep];

  function timerOf(i: number): StepTimer {
    if (!timers[i]) {
      timers[i] = { left: Number(steps[i]?.timerSec) || 0, running: false, endAt: 0 };
    }
    return timers[i];
  }

  function goStep(i: number) {
    if (i < 0 || i >= steps.length) return;
    focusTitleRef.current = true;
    curStepRef.current = i;
    setCurStep(i);
    setLive('Trin ' + (i + 1) + ' af ' + steps.length);
  }

  function toggleTimer() {
    const i = curStepRef.current;
    const st = steps[i];
    if (!st || !st.timerSec) return;
    const t = timerOf(i);
    if (t.running) {
      t.left = Math.max(0, Math.ceil((t.endAt - Date.now()) / 1000));
      t.running = false;
    } else {
      if (t.left <= 0) t.left = st.timerSec;
      t.endAt = Date.now() + t.left * 1000;
      t.running = true;
    }
    setTickVersion((v) => v + 1);
  }

  /* Body class while the surface is open (CSS hides nav/footer, locks overflow). */
  useEffect(() => {
    document.body.classList.add('is-cook');
    return () => {
      document.body.classList.remove('is-cook');
    };
  }, []);

  /* Initial focus lands on the close button (openCook). */
  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
  }, []);

  /* Step changes focus the step title (paintStep's focus flag). */
  useEffect(() => {
    if (!focusTitleRef.current) return;
    focusTitleRef.current = false;
    titleRef.current?.focus({ preventScroll: true });
  }, [curStep]);

  /* Countdown tick for as long as the surface is mounted; background timers
     keep running across step changes (only the shown number is painted). */
  useEffect(() => {
    const id = window.setInterval(() => {
      let flipped = false;
      let anyRunning = false;
      Object.keys(timers).forEach((k) => {
        const t = timers[Number(k)];
        if (!t.running) return;
        t.left = Math.max(0, Math.ceil((t.endAt - Date.now()) / 1000));
        if (t.left <= 0) {
          t.running = false;
          flipped = true;
          setLive('Tid! Trin ' + (Number(k) + 1) + ' er færdigt.');
        } else {
          anyRunning = true;
        }
      });
      if (anyRunning || flipped) setTickVersion((v) => v + 1);
    }, 250);
    return () => window.clearInterval(id);
  }, [timers]);

  /* Keyboard: Escape closes, arrows change step, Space toggles the timer
     unless the target is a button or field. While a dialog is open the
     dialog owns the keyboard (Escape closes only the dialog). */
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (infoOpen || editOpen) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        window.location.href = viewUrl;
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        goStep(curStepRef.current + (e.key === 'ArrowRight' ? 1 : -1));
        return;
      }
      if (e.key === ' ' || e.key === 'Spacebar') {
        const tag = ((e.target as HTMLElement | null)?.tagName || '').toLowerCase();
        if (tag === 'button' || tag === 'input' || tag === 'textarea' || tag === 'select') return;
        e.preventDefault();
        toggleTimer();
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // goStep/toggleTimer read the latest steps via closure + refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [infoOpen, editOpen, steps, viewUrl]);

  if (!step) return null;
  const timer = timerOf(curStep);

  return (
    <section
      className="cook on-dark"
      id="cook"
      aria-label="Madlavning"
      onTouchStart={(e) => {
        const t = e.changedTouches[0];
        if (t) touchRef.current = { x: t.clientX, y: t.clientY };
      }}
      onTouchEnd={(e) => {
        const start = touchRef.current;
        touchRef.current = null;
        if (!start || infoOpen || editOpen) return;
        const t = e.changedTouches[0];
        if (!t) return;
        const dx = t.clientX - start.x;
        const dy = t.clientY - start.y;
        if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 2) return;
        goStep(curStepRef.current + (dx < 0 ? 1 : -1));
      }}
    >
      <div className="cook__band" id="cookBand" aria-hidden="true">
        {n >= 2 ? (
          <CookTimeline
            durationsSec={steps.map((s) => s.timerSec)}
            activeIndex={curStep}
          />
        ) : null}
      </div>
      <header className="cook__top">
        <a
          className="cook__rnd"
          href={viewUrl}
          aria-label="Luk madlavning"
          ref={closeRef}
        >
          <CookIcon name="close" />
        </a>
        <p className="cook__name">{rec.name}</p>
        <button
          type="button"
          className="cook__rnd"
          id="cookInfoBtn"
          aria-label="Opskriftsdetaljer"
          aria-haspopup="dialog"
          onClick={() => setInfoOpen(true)}
        >
          <CookIcon name="info" />
        </button>
      </header>
      {draft.removed && draft.removed.length ? (
        <p className="cook__alert">{allergenNoticeText(draft.removed)}</p>
      ) : null}
      <nav className="cook__prog" id="cookProg" aria-label="Trin i opskriften">
        {steps.map((s, k) => (
          <button
            key={k}
            type="button"
            className="cook__seg"
            aria-label={'Trin ' + (k + 1) + ' af ' + n}
            aria-current={k === curStep ? 'step' : undefined}
            onClick={() => goStep(k)}
          />
        ))}
      </nav>
      <div className="cook__stage" id="cookStage" key={curStep}>
        <p className="label cook__stepno">Trin {curStep + 1} af {n}</p>
        <h2 className="cook__title serif" id="cookTitle" tabIndex={-1} ref={titleRef}>
          {step.t}
        </h2>
        <p className="cook__text" id="cookText">
          {step.d}
        </p>
        <button
          type="button"
          className="link cook__edit"
          id="cookEditBtn"
          onClick={() => setEditOpen(true)}
        >
          ⋯ Ret trinnet
        </button>
        {step.timerSec > 0 ? (
          <div className="cook__timer">
            <span className="cook__count" id="cookCount">
              {timeText(timer)}
            </span>
            <button
              type="button"
              className="cook__play"
              aria-pressed={timer.running}
              aria-label={timer.running ? 'Pause tid' : 'Start tid'}
              onClick={toggleTimer}
            >
              <CookIcon name={timer.running ? 'pause' : 'play'} />
            </button>
            <p className="cook__hint">vejledende tid</p>
          </div>
        ) : null}
      </div>
      <footer className="cook__nav">
        <div className="cook__navgroup">
          <button
            type="button"
            className="cook__navbtn"
            aria-label="Forrige trin"
            disabled={curStep === 0}
            onClick={() => goStep(curStepRef.current - 1)}
          >
            <CookIcon name="prev" />
          </button>
          <button
            type="button"
            className="cook__navbtn"
            aria-label="Næste trin"
            disabled={curStep === n - 1}
            onClick={() => goStep(curStepRef.current + 1)}
          >
            <CookIcon name="next" />
          </button>
        </div>
        <p className="cook__of" id="cookOf">
          {curStep + 1} af {n}
        </p>
      </footer>
      <p className="cook__note">Tiderne er vejledende</p>
      <p className="sr" id="cookLive" role="status" aria-live="polite">
        {live}
      </p>
      <CookInfoDialog
        open={infoOpen}
        onOpenChange={setInfoOpen}
        finalFocus="#cookInfoBtn"
        name={rec.name}
        ingredients={draft.ingredients}
        weekState={weekState}
        kidName={kidName}
        kidNote={rec.kid}
        minutes={minutes}
        stepCount={n}
        removed={draft.removed}
        provenance={provenance}
      />
      <CookStepEditDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        finalFocus="#cookEditBtn"
        stepIndex={curStep}
        stepCount={n}
        stepTitle={step.t}
        stepText={step.d}
        onSave={(text) => {
          const i = curStepRef.current;
          setSteps((prev) => prev.map((s, k) => (k === i ? { ...s, d: text } : s)));
        }}
      />
    </section>
  );
}
