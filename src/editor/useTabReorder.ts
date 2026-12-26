import { useEffect, useRef, useState, type RefObject, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent } from "react";

export interface TabDrop {
  source: string;
  target: string;
  position: "before" | "after";
}

export function tabDropTarget(source: string, x: number, tabs: readonly { path: string; left: number; right: number }[]): TabDrop | null {
  const others = tabs.filter((tab) => tab.path !== source);
  if (others.length === 0) return null;
  const next = others.find((tab) => x < (tab.left + tab.right) / 2);
  return next ? { source, target: next.path, position: "before" }
    : { source, target: others[others.length - 1].path, position: "after" };
}

// Pointer events also work when a desktop WebView intercepts native HTML dragging.
export function useTabReorder(tabsRef: RefObject<HTMLDivElement>, onMove: (drop: TabDrop) => void) {
  const [drag, setDrag] = useState<TabDrop | null>(null);
  const moveRef = useRef(onMove);
  moveRef.current = onMove;
  const pointer = useRef<{ source: string; id: number; startX: number; startY: number; x: number; y: number; active: boolean } | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => {
    let frame: number | undefined;
    let clickTimer: number | undefined;
    const target = (): TabDrop | null => {
      const current = pointer.current;
      const strip = tabsRef.current;
      if (!current || !strip) return null;
      const bounds = strip.getBoundingClientRect();
      if (current.y < bounds.top || current.y > bounds.bottom || current.x < bounds.left || current.x > bounds.right) return null;
      const tabs = Array.from(strip.querySelectorAll<HTMLElement>("[data-tab-path]")).map((tab) => {
        const rect = tab.getBoundingClientRect();
        return { path: tab.dataset.tabPath!, left: rect.left, right: rect.right };
      });
      if (!tabs.some((tab) => tab.path === current.source)) return null;
      return tabDropTarget(current.source, current.x, tabs);
    };
    const stop = (commit: boolean) => {
      const current = pointer.current;
      if (!current) return;
      const drop = current.active && commit ? target() : null;
      pointer.current = null;
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      frame = undefined;
      try { tabsRef.current?.releasePointerCapture(current.id); } catch { /* Capture may already be released. */ }
      if (current.active) {
        suppressClick.current = true;
        clickTimer = window.setTimeout(() => { suppressClick.current = false; }, 0);
      }
      setDrag(null);
      if (drop) moveRef.current(drop);
    };
    const animate = () => {
      const current = pointer.current;
      const strip = tabsRef.current;
      if (!current?.active || !strip) return;
      const rect = strip.getBoundingClientRect();
      if (current.y >= rect.top && current.y <= rect.bottom) {
        const edge = Math.min(36, rect.width / 4);
        if (current.x < rect.left + edge) strip.scrollLeft -= Math.min(18, (rect.left + edge - current.x) / 2);
        else if (current.x > rect.right - edge) strip.scrollLeft += Math.min(18, (current.x - rect.right + edge) / 2);
      }
      const drop = target();
      setDrag((previous) => previous?.source === drop?.source && previous?.target === drop?.target && previous?.position === drop?.position ? previous : drop);
      frame = window.requestAnimationFrame(animate);
    };
    const move = (event: PointerEvent) => {
      const current = pointer.current;
      if (!current || current.id !== event.pointerId) return;
      current.x = event.clientX;
      current.y = event.clientY;
      if (!current.active && Math.hypot(current.x - current.startX, current.y - current.startY) >= 5) {
        current.active = true;
        try { tabsRef.current?.setPointerCapture(current.id); } catch { /* The pointer can leave the WebView. */ }
        animate();
      }
      if (current.active) event.preventDefault();
    };
    const up = (event: PointerEvent) => {
      if (pointer.current?.id !== event.pointerId) return;
      pointer.current.x = event.clientX;
      pointer.current.y = event.clientY;
      stop(true);
    };
    const cancel = () => stop(false);
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && pointer.current) { event.preventDefault(); cancel(); }
    };
    document.addEventListener("pointermove", move, { passive: false });
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", cancel);
    document.addEventListener("keydown", key);
    window.addEventListener("blur", cancel);
    return () => {
      cancel();
      if (clickTimer !== undefined) window.clearTimeout(clickTimer);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", cancel);
      document.removeEventListener("keydown", key);
      window.removeEventListener("blur", cancel);
    };
  }, [tabsRef]);

  const begin = (event: ReactPointerEvent, source: string) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    suppressClick.current = false;
    pointer.current = { source, id: event.pointerId, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, active: false };
  };
  const onClickCapture = (event: ReactMouseEvent) => {
    if (suppressClick.current) { event.preventDefault(); event.stopPropagation(); suppressClick.current = false; }
  };
  return { drag, begin, onClickCapture };
}
