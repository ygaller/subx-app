import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';

/** The phone's own back gesture starts here. */
const EDGE = 24;
/** Below this a finger hasn't chosen a direction yet. */
const START = 10;
const FAR = 70;
/** Pixels per millisecond. A quick flick may be shorter. */
const QUICK = 0.4;

/**
 * Moves with a finger that goes sideways anywhere on the week or month: left for later, right for earlier.
 * Without `onPrev` or `onNext` there is nothing more in that direction, and it springs back.
 */
export function Swipe({ onPrev, onNext, children }: { onPrev?: () => void; onNext?: () => void; children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  const actions = useRef({ onPrev, onNext });
  useLayoutEffect(() => { actions.current = { onPrev, onNext }; });

  useEffect(() => {
    const moving = content.current!;
    const area = moving.closest<HTMLElement>('.pane-list, .month')!;
    const still = matchMedia('(prefers-reduced-motion:reduce)');
    let start: { x: number; y: number; time: number } | null = null;
    let sideways = false;
    let dx = 0;

    const slideFrom = (x: number) => {
      moving.style.transform = '';
      if (x && !still.matches) moving.animate([{ transform: `translateX(${x}px)` }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
    };
    const stop = () => {
      if (sideways) slideFrom(shift());
      start = null;
      sideways = false;
    };
    const action = () => (dx < 0 ? actions.current.onNext : actions.current.onPrev);
    const shift = () => (action() ? dx : dx / 5);

    const down = (e: TouchEvent) => {
      stop();
      const { clientX: x, clientY: y } = e.touches[0]!;
      // A zoomed page needs sideways movement to look around.
      if (e.touches.length > 1 || x < EDGE || x > innerWidth - EDGE || (visualViewport?.scale ?? 1) > 1.01) return;
      start = { x, y, time: e.timeStamp };
      dx = 0;
    };
    const move = (e: TouchEvent) => {
      if (!start) return;
      const { clientX, clientY } = e.touches[0]!;
      dx = clientX - start.x;
      if (!sideways) {
        const dy = Math.abs(clientY - start.y);
        if (Math.max(Math.abs(dx), dy) < START) return;
        // Scrolling, which the browser does by itself.
        if (Math.abs(dx) < dy * 1.5 || !e.cancelable) { start = null; return; }
        sideways = true;
      }
      e.preventDefault();
      if (!still.matches) moving.style.transform = `translateX(${shift()}px)`;
    };
    const up = (e: TouchEvent) => {
      const go = action();
      const quick = start && Math.abs(dx) / (e.timeStamp - start.time) > QUICK && Math.abs(dx) > FAR / 2;
      if (!sideways || !go || !(Math.abs(dx) > FAR || quick)) return stop();
      start = null;
      sideways = false;
      go();
      slideFrom(dx < 0 ? area.clientWidth / 2 : -area.clientWidth / 2);
      // The dates say where the swipe led.
      const top = area.querySelector('.top')!;
      if (top.getBoundingClientRect().top < 0) top.scrollIntoView();
    };

    area.addEventListener('touchstart', down, { passive: true });
    area.addEventListener('touchmove', move, { passive: false });
    area.addEventListener('touchend', up);
    area.addEventListener('touchcancel', stop);
    return () => {
      area.removeEventListener('touchstart', down);
      area.removeEventListener('touchmove', move);
      area.removeEventListener('touchend', up);
      area.removeEventListener('touchcancel', stop);
    };
  }, []);

  return <div className="swipe"><div ref={content}>{children}</div></div>;
}
