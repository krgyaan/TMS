import { ThemeProvider } from "@/app/providers/ThemeProvider";
import { AuthProvider } from "@/contexts/AuthContext";
import { DocumentTitle } from "@/components/document-title";
import { UpdateBanner } from "@/components/update-banner";
import AppRoutes from "@/app/routes";
import { AllCommunityModule, ModuleRegistry } from 'ag-grid-community';

// Register all Community features
ModuleRegistry.registerModules([AllCommunityModule]);

const App = () => {
    return (
        <>
            <DocumentTitle title="Dashboard | TMS" />
            <ThemeProvider defaultTheme="dark" storageKey="tms-ui-theme">
                <AuthProvider>
                    <AppRoutes />
                </AuthProvider>
                <UpdateBanner />
            </ThemeProvider>
        </>
    );
};

export default App;
