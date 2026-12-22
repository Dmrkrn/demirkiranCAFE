import { RefObject, useCallback, useEffect, useState } from 'react';

export function useActivityFullscreen(targetRef: RefObject<HTMLElement | null>) {
    const [isFullscreen, setIsFullscreen] = useState(false);

    useEffect(() => {
        const onChange = () => {
            setIsFullscreen(Boolean(document.fullscreenElement && document.fullscreenElement === targetRef.current));
        };
        document.addEventListener('fullscreenchange', onChange);
        return () => document.removeEventListener('fullscreenchange', onChange);
    }, [targetRef]);

    const toggleFullscreen = useCallback(async () => {
        const el = targetRef.current;
        if (!el) return;
        try {
            if (document.fullscreenElement) {
                await document.exitFullscreen();
            } else {
                await el.requestFullscreen();
            }
        } catch {
            // Electron/browser fallback ignored
        }
    }, [targetRef]);

    return { isFullscreen, toggleFullscreen };
}
