import {useEffect, useRef, useState, type RefObject} from "react";

/**
 * Whether an element's content overflows it. Keyboard users can only scroll what they can focus,
 * and a tab stop on a block that doesn't scroll is noise.
 */
export function useScrollable<T extends HTMLElement>(): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [scrollable, setScrollable] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const measure = () => {
      setScrollable(element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const child of element.children) {
      observer.observe(child);
    }
    return () => observer.disconnect();
    // Runs after every render, because the children to watch may have changed.
  });

  return [ref, scrollable];
}
