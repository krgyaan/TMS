import { useAuth } from "@/contexts/AuthContext";
import { useFieldMode } from "@/hooks/useFieldMode";
import { FIELD_DASHBOARD_TILES } from "@/lib/field-mode";
import { useNavigate } from "react-router-dom";
import { BirthdaysWidget } from "./components/BirthdaysWidget";
import { CircularsWidget } from "./components/CircularsWidget";
import DashboardCalendar from "./components/DashboardCalendar";
import { QuickActionCard } from "./components/QuickActionCard";
import { SoonExpiringTimers } from "./components/SoonExpiringTimers";
import { quickActions } from "./helpers/dashboard.constants";

const Dashboard = () => {
    const navigate = useNavigate();
    const { teamId, isSuperUser, isAdmin, canRead } = useAuth();
    const isFieldMode = useFieldMode();

    const isTenderingTeam = teamId == 1 || teamId == 2 || isSuperUser || isAdmin;

    if (isFieldMode) {
        return (
            <div className="space-y-6 p-8">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {FIELD_DASHBOARD_TILES.filter(tile => !tile.permission || canRead(tile.permission)).map(tile => (
                        <QuickActionCard
                            key={tile.title}
                            title={tile.title}
                            subtitle={tile.subtitle}
                            icon={tile.icon}
                            color={tile.color}
                            bgColor={tile.bgColor}
                            onClick={() => navigate(tile.url)}
                        />
                    ))}
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-6 p-8">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {/* Quick Actions */}
                <div className="col-span-1 md:col-span-2 flex flex-col gap-2">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2">
                        {quickActions
                            .filter(
                                action =>
                                    (action.title !== "New Tender" || isTenderingTeam) &&
                                    (action.title !== "New Work Order" || isAdmin || isSuperUser) &&
                                    (!action.permission || canRead(action.permission)),
                            )
                            .map((action) => (
                            <QuickActionCard
                                key={action.title}
                                {...action}
                                onClick={() => action?.path && navigate(action.path)}
                            />
                        ))}
                    </div>
                    {/* Upcoming Birthdays - fills the gap below the cards */}
                    <BirthdaysWidget />
                </div>
                {/* Notice Board & Circulars Section */}
                <div className="col-span-1 md:col-span-1">
                    <CircularsWidget />
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {/* Calendar Section */}
                <div className="col-span-1 md:col-span-2">
                    <DashboardCalendar />                    
                </div>

                {/* Soon Expiring Timers */}
                <div className="col-span-1 md:col-span-1">
                    <SoonExpiringTimers />
                </div>
            </div>
        </div>
    );
};

export default Dashboard;