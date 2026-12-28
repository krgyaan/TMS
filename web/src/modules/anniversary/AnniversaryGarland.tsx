import { useId } from "react";

import { cn } from "@/lib/utils";

type AnniversaryGarlandProps = {
    className?: string;
};

const BUNTING_WIDTH = 28;
const BUNTING_COUNT = 8;
const BUNTING_HEIGHT = 32;

const BUNTING_COLORS = [
    "fill-amber-400 dark:fill-amber-300",
    "fill-rose-500 dark:fill-rose-400",
    "fill-sky-500 dark:fill-sky-400",
    "fill-yellow-400 dark:fill-yellow-300",
    "fill-emerald-500 dark:fill-emerald-400",
    "fill-orange-500 dark:fill-orange-400",
    "fill-violet-500 dark:fill-violet-400",
    "fill-amber-500 dark:fill-amber-400",
];

/**
 * Reusable decorative bunting garland. Purely visual, non-interactive and
 * statically rendered (no animation), so it is safe in either theme.
 */
export function AnniversaryGarland({ className }: AnniversaryGarlandProps) {
    const rawId = useId();
    const patternId = `anniversary-garland-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
    const patternWidth = BUNTING_WIDTH * BUNTING_COUNT;

    return (
        <div
            aria-hidden="true"
            className={cn(
                "pointer-events-none absolute inset-x-0 top-0 z-20 h-8 select-none overflow-hidden",
                className,
            )}
        >
            <svg
                aria-hidden="true"
                focusable="false"
                className="block h-full w-full"
            >
                <defs>
                    <pattern
                        id={patternId}
                        width={patternWidth}
                        height={BUNTING_HEIGHT}
                        patternUnits="userSpaceOnUse"
                        patternContentUnits="userSpaceOnUse"
                    >
                        <line
                            x1="0"
                            y1="3"
                            x2={patternWidth}
                            y2="3"
                            className="stroke-amber-600/80 dark:stroke-amber-300/70"
                            strokeWidth="1.25"
                            vectorEffect="non-scaling-stroke"
                        />
                        {BUNTING_COLORS.map((colorClass, index) => {
                            const left = index * BUNTING_WIDTH;
                            const points = [
                                `${left + 3},3.5`,
                                `${left + BUNTING_WIDTH - 3},3.5`,
                                `${left + BUNTING_WIDTH / 2},29`,
                            ].join(" ");

                            return (
                                <polygon
                                    key={index}
                                    points={points}
                                    className={cn(
                                        colorClass,
                                        "stroke-amber-700/25 dark:stroke-amber-950/30",
                                    )}
                                    strokeWidth="0.75"
                                    strokeLinejoin="round"
                                    vectorEffect="non-scaling-stroke"
                                />
                            );
                        })}
                    </pattern>
                </defs>
                <rect width="100%" height="100%" fill={`url(#${patternId})`} />
            </svg>
        </div>
    );
}
