import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function ImageStudioPage({ children, onExit }: { children: ReactNode; onExit: () => void }) {
  const host = document.querySelector('.staff-app') ?? document.body;
  const page = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const siblings = Array.from(host.children).filter((child): child is HTMLElement =>
      child instanceof HTMLElement && child !== page.current && !child.inert,
    );
    for (const sibling of siblings) sibling.inert = true;
    page.current?.focus({ preventScroll: true });
    return () => { for (const sibling of siblings) sibling.inert = false; };
  }, [host]);

  return createPortal(<main ref={page} className="image-studio-page" aria-label="Edit image" tabIndex={-1}
    onKeyDown={event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      onExit();
    }}>
    {children}
  </main>, host);
}
