import { RefObject, useEffect, useState } from 'react';

export function useStageScale(
    containerRef: RefObject<HTMLElement | null>,
    designWidth: number,
    designHeight: number,
    padding = 16,
    minScale = 0.42,
    maxScale = 1.18,
): number {
    const [scale, setScale] = useState(1);

    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;

        const compute = () => {
            const rect = el.getBoundingClientRect();
            const availW = Math.max(120, rect.width - padding * 2);
            const availH = Math.max(120, rect.height - padding * 2);
            const next = Math.max(minScale, Math.min(maxScale, availW / designWidth, availH / designHeight));
            setScale((prev) => (Math.abs(prev - next) < 0.005 ? prev : next));
        };

        compute();
        const ro = new ResizeObserver(compute);
        ro.observe(el);
        return () => ro.disconnect();
    }, [containerRef, designWidth, designHeight, padding, minScale, maxScale]);

    return scale;
}
