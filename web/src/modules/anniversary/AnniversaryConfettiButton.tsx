import { useCallback, useEffect, useRef } from "react";
import type { CreateTypes as ConfettiInstance } from "canvas-confetti";
import { PartyPopper } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { ANNIVERSARY_CONFIG } from "./config";

const BURST_DURATION_MS = 3000;

const GOLD_COLORS = ["#FFD700", "#FFC300", "#F4B400", "#FFE066", "#FFF3B0"];
const FESTIVE_COLORS = [
    "#F43F5E",
    "#FB923C",
    "#38BDF8",
    "#34D399",
    "#A78BFA",
    "#F472B6",
];
const CONFETTI_COLORS = [...GOLD_COLORS, ...FESTIVE_COLORS];

type AnniversaryConfettiButtonProps = {
    className?: string;
};

/**
 * Floating celebration button. Lazily loads canvas-confetti on first click and
 * runs a finite ~3s two-sided burst sequence, then stops and clears the canvas.
 */
export function AnniversaryConfettiButton({
    className,
}: AnniversaryConfettiButtonProps) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const confettiRef = useRef<ConfettiInstance | null>(null);
    const animationFrameRef = useRef<number | null>(null);
    const clickTokenRef = useRef(0);

    const stopAnimation = useCallback(() => {
        if (animationFrameRef.current !== null) {
            cancelAnimationFrame(animationFrameRef.current);
            animationFrameRef.current = null;
        }
        confettiRef.current?.reset();
    }, []);

    useEffect(() => {
        return () => {
            clickTokenRef.current += 1;
            if (animationFrameRef.current !== null) {
                cancelAnimationFrame(animationFrameRef.current);
                animationFrameRef.current = null;
            }
            confettiRef.current?.reset();
            confettiRef.current = null;
        };
    }, []);

    const handleClick = useCallback(async () => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const clickToken = ++clickTokenRef.current;

        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            stopAnimation();
            return;
        }

        // Restart cleanly if the button is clicked again mid-celebration.
        if (animationFrameRef.current !== null) {
            cancelAnimationFrame(animationFrameRef.current);
            animationFrameRef.current = null;
        }

        let fire = confettiRef.current;
        if (!fire) {
            try {
                const confettiModule = await import("canvas-confetti");
                if (clickToken !== clickTokenRef.current || !canvasRef.current) {
                    return;
                }
                fire = confettiModule.default.create(canvasRef.current, {
                    resize: true,
                    useWorker: true,
                });
                confettiRef.current = fire;
            } catch {
                return;
            }
        }

        fire.reset();

        const startedAt = performance.now();

        const tick = (now: number) => {
            const prefersReducedMotion = window.matchMedia(
                "(prefers-reduced-motion: reduce)",
            ).matches;

            if (now - startedAt >= BURST_DURATION_MS || prefersReducedMotion) {
                animationFrameRef.current = null;
                fire.reset();
                return;
            }

            fire({
                particleCount: 2,
                angle: 60,
                spread: 55,
                startVelocity: 55,
                origin: { x: 0, y: 0.72 },
                colors: CONFETTI_COLORS,
                scalar: 0.95,
                ticks: 160,
                disableForReducedMotion: true,
            });
            fire({
                particleCount: 2,
                angle: 120,
                spread: 55,
                startVelocity: 55,
                origin: { x: 1, y: 0.72 },
                colors: CONFETTI_COLORS,
                scalar: 0.95,
                ticks: 160,
                disableForReducedMotion: true,
            });

            animationFrameRef.current = requestAnimationFrame(tick);
        };

        animationFrameRef.current = requestAnimationFrame(tick);
    }, [stopAnimation]);

    return (
        <>
            <canvas
                ref={canvasRef}
                aria-hidden="true"
                className="pointer-events-none fixed inset-0 z-40 size-full"
            />
            <Tooltip>
                <TooltipTrigger asChild>
                    <Button
                        type="button"
                        size="icon"
                        aria-label={ANNIVERSARY_CONFIG.tooltip}
                        onClick={handleClick}
                        className={cn(
                            "fixed right-5 bottom-5 z-40 size-11 rounded-full border border-amber-200/70 bg-gradient-to-br from-amber-300 via-yellow-400 to-amber-500 text-amber-950 shadow-lg shadow-amber-500/30 transition-all duration-200 hover:-translate-y-0.5 hover:scale-105 hover:shadow-xl hover:shadow-amber-500/40 active:scale-95 motion-reduce:transform-none motion-reduce:transition-none focus-visible:ring-amber-400/60 dark:border-amber-300/30 dark:from-amber-400 dark:via-yellow-400 dark:to-amber-600",
                            className,
                        )}
                    >
                        <PartyPopper className="size-5" strokeWidth={2.2} />
                    </Button>
                </TooltipTrigger>
                <TooltipContent
                    side="left"
                    sideOffset={10}
                    className="text-xs font-medium"
                >
                    {ANNIVERSARY_CONFIG.tooltip}
                </TooltipContent>
            </Tooltip>
        </>
    );
}
