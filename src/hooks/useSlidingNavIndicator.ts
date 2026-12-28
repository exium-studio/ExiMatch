import { useCallback, useLayoutEffect, useRef } from 'react';

export function useSlidingNavIndicator<T extends string>(
  activeKey: T,
  trackedKeys: readonly T[],
  isMounted = true,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const indicatorRef = useRef<HTMLSpanElement | null>(null);
  const itemRefs = useRef<Partial<Record<T, HTMLButtonElement | null>>>({});
  const wasVisibleRef = useRef(false);

  const setItemRef = useCallback(
    (key: T) => (el: HTMLButtonElement | null) => {
      itemRefs.current[key] = el;
    },
    [],
  );

  useLayoutEffect(() => {
    const container = containerRef.current;
    const indicator = indicatorRef.current;
    if (!isMounted || !container || !indicator) {
      wasVisibleRef.current = false;
      return;
    }

    const updatePosition = (animateIfVisible: boolean) => {
      const containerRect = container.getBoundingClientRect();
      if (containerRect.width === 0 || containerRect.height === 0) {
        return;
      }

      const isTracked = trackedKeys.includes(activeKey);
      const targetEl = isTracked ? itemRefs.current[activeKey] : null;

      if (!isTracked || !targetEl) {
        wasVisibleRef.current = false;
        indicator.style.opacity = '0';
        return;
      }

      const targetRect = targetEl.getBoundingClientRect();
      const x = targetRect.left - containerRect.left;
      const y = targetRect.top - containerRect.top;

      if (!animateIfVisible || !wasVisibleRef.current) {
        indicator.style.transition = 'none';
        indicator.style.width = `${targetRect.width}px`;
        indicator.style.height = `${targetRect.height}px`;
        indicator.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        void indicator.offsetWidth;
        indicator.style.transition = '';
      } else {
        indicator.style.width = `${targetRect.width}px`;
        indicator.style.height = `${targetRect.height}px`;
        indicator.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      }

      indicator.style.opacity = '1';
      wasVisibleRef.current = true;
    };

    updatePosition(true);

    const observer = new ResizeObserver(() => {
      updatePosition(false);
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
    };
  }, [activeKey, trackedKeys, isMounted]);

  return { containerRef, indicatorRef, setItemRef };
}
