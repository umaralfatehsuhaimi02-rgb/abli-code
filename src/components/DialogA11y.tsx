import { useEffect } from 'react';

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

// Watches for open dialogs: moves focus into them, keeps Tab inside, closes on Escape and gives focus back afterwards.
export function DialogA11y() {
  useEffect(() => {
    const stack: { el: HTMLElement; prev: HTMLElement | null }[] = [];
    const sync = () => {
      const live = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'));
      for (const el of live) {
        if (stack.some((s) => s.el === el)) continue;
        stack.push({ el, prev: document.activeElement as HTMLElement | null });
        if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
        el.style.outline = 'none';
        if (!el.contains(document.activeElement)) (el.querySelector<HTMLElement>('input,textarea') || el.querySelector<HTMLElement>(FOCUSABLE) || el).focus();
      }
      for (let i = stack.length - 1; i >= 0; i--) {
        if (live.includes(stack[i].el)) continue;
        const [gone] = stack.splice(i, 1);
        try { gone.prev?.focus?.(); } catch {}
      }
    };
    const mo = new MutationObserver(sync);
    mo.observe(document.body, { childList: true, subtree: true });
    sync();
    const onKey = (e: KeyboardEvent) => {
      const top = stack[stack.length - 1]?.el;
      if (!top) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        const btn = top.querySelector<HTMLElement>('button[aria-label="Close"],button[title="Close"]');
        (btn || top).click();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = Array.from(top.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null);
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === top)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { mo.disconnect(); document.removeEventListener('keydown', onKey, true); };
  }, []);
  return null;
}
