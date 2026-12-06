import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

function scrollToTopOfWindow(el: HTMLElement) {
  const scroller = el.closest('.changelog__body, .whats-new__body');
  if (!(scroller instanceof HTMLElement)) return;
  const top = scroller.scrollTop + (el.getBoundingClientRect().top - scroller.getBoundingClientRect().top);
  scroller.scrollTo({ top, behavior: 'smooth' });
}

export function DrawerSpoiler({
  title,
  children,
  className,
  meta,
  defaultOpen = false,
  scrollOnOpen = false,
}: {
  title: string;
  children: ReactNode;
  className?: string;
  meta?: ReactNode;
  defaultOpen?: boolean;
  scrollOnOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = rootRef.current;
    if (!open || !scrollOnOpen || !el) return;
    const collapse = el.querySelector('.drawer-spoiler__collapse');
    const run = () => scrollToTopOfWindow(el);
    run();
    collapse?.addEventListener('transitionend', run);
    return () => collapse?.removeEventListener('transitionend', run);
  }, [open, scrollOnOpen]);

  return (
    <div
      ref={rootRef}
      className={
        'drawer-spoiler' +
        (open ? ' is-open' : '') +
        (className ? ` ${className}` : '')
      }
    >
      <button
        type="button"
        className="drawer-spoiler__summary"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="drawer-spoiler__title">{title}</span>
        {meta ? <span className="drawer-spoiler__meta">{meta}</span> : null}
      </button>
      <div
        id={panelId}
        className="drawer-spoiler__collapse"
        role="region"
        aria-label={title}
        inert={open ? undefined : true}
      >
        <div className="drawer-spoiler__collapse-inner">
          <div className="drawer-spoiler__body">{children}</div>
        </div>
      </div>
    </div>
  );
}
