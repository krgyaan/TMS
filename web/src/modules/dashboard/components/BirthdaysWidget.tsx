import { useUpcomingBirthdays } from "@/hooks/api/useUsers";
import { Cake, Gift, Loader2, PartyPopper, Sparkles } from "lucide-react";

export const BirthdaysWidget = () => {
    // Only birthdays that fall today (days = 0), visible to every authenticated user.
    const { data: birthdays, isLoading, error } = useUpcomingBirthdays(0);

    if (error) {
        return null;
    }

    const todaysBirthdays = birthdays || [];
    const hasBirthdayToday = todaysBirthdays.length > 0;

    // Hide the section entirely when nobody has a birthday today.
    if (!isLoading && !hasBirthdayToday) {
        return null;
    }

    return (
        <div className="relative overflow-hidden rounded-2xl border border-border/50 bg-card/60 px-4 py-3 shadow-sm backdrop-blur-xl">
            <div className="pointer-events-none absolute -right-5 -top-6 h-20 w-20 rounded-full bg-primary/10" />
            <div className="relative flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary dark:bg-primary/20">
                    {hasBirthdayToday ? <PartyPopper className="h-5 w-5" /> : <Cake className="h-5 w-5" />}
                </div>

                <div className="min-w-0 flex-1">
                    {isLoading ? (
                        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                            Loading birthdays...
                        </span>
                    ) : (
                        <>
                            <p className="flex items-center gap-1.5 text-sm font-bold">
                                <span className="bg-gradient-to-r from-primary to-blue-600 bg-clip-text text-transparent">
                                    Volks Energie wishes you a Happy Birthday!
                                </span>
                                <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" />
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                {todaysBirthdays.map((birthday) => (
                                    <span key={birthday.userId} className="inline-flex items-center gap-1.5">
                                        <Cake className="h-3.5 w-3.5 shrink-0 text-primary" />
                                        <span className="font-semibold text-foreground">{birthday.name}</span>
                                    </span>
                                ))}
                            </div>
                        </>
                    )}
                </div>

                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary/15 to-blue-500/10 text-primary ring-1 ring-primary/10 dark:from-primary/25 dark:to-blue-500/15">
                    <Gift className="h-5 w-5" />
                </div>
            </div>
        </div>
    );
};
