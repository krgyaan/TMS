import { Routes, Route, Navigate } from "react-router-dom";
import { lazy } from "react";
import ProtectedRoute from "@/components/ProtectedRoute";
import PublicOnlyRoute from "@/components/PublicOnlyRoute";
import DashboardLayout from "@/app/layout/DashboardLayout";
import Login from "@/modules/auth/login";
import SignUp from "@/modules/auth/sign-up";
import ForgotPasswordPage from "@/modules/auth/forgot-password";
import Dashboard from "@/modules/dashboard";
import { RouteWrapper } from "./components/RouteWrapper";
import { FieldGate } from "./components/FieldGate";
import { paths } from "./paths";

// Auth
const Auth_GoogleCallback = lazy(() => import("@/modules/auth/google-callback"));

// Public customer feedback form (no login / no app layout)
const Public_CustomerFeedbackForm = lazy(() => import("@/modules/services/service-feedback/ServiceFeedbackFormPage"));

// Public notification detail page (token-gated, no login / no app layout)
const Public_NotificationDetail = lazy(() => import("@/modules/notifications/public/NotificationPublicPage"));

// Short-link redirect page (/n/:token → /notify/:token, no login / no app layout)
const Public_UrlRedirect = lazy(() => import("@/modules/notifications/public/UrlRedirectPage"));

// Verification demo page
const ExtractionPreviewDemoPage = lazy(() => import("@/modules/tendering/info-sheet/components/ExtractionPreviewDemoPage"));

// Section Routes
const MasterRoutes = lazy(() => import("./sections/master.routes"));
const TenderingRoutes = lazy(() => import("./sections/tendering.routes"));
const OperationsRoutes = lazy(() => import("./sections/operations.routes"));
const ServicesRoutes = lazy(() => import("./sections/services.routes"));
const BIDashboardRoutes = lazy(() => import("./sections/bi-dashboard.routes"));
const AccountsRoutes = lazy(() => import("./sections/accounts.routes"));
const CRMRoutes = lazy(() => import("./sections/crm.routes"));
const PerformanceRoutes = lazy(() => import("./sections/performance.routes"));
const IntegrationsRoutes = lazy(() => import("./sections/integrations.routes"));
const SharedRoutes = lazy(() => import("./sections/shared.routes"));
const DocumentDashboardRoutes = lazy(() => import("./sections/document-dashboard.routes"));
const HrmsRoutes = lazy(() => import("./sections/hrms.routes"));
const ProfileRoutes = lazy(() => import("./sections/profile.routes"));
const TrainingRoutes = lazy(() => import("./sections/training.routes"));
const SystemRoutes = lazy(() => import("./sections/system.routes"));
const QueueMonitoringRoutes = lazy(() => import("./sections/queue-monitoring.routes"));

import { ProfileProvider } from "@/modules/profile/contexts/ProfileContext";

export default function AppRoutes() {
    return (
        <Routes>
            {/* ==================== PUBLIC ROUTES ==================== */}
            <Route
                path={paths.auth.googleCallback}
                element={
                    <RouteWrapper>
                        <Auth_GoogleCallback />
                    </RouteWrapper>
                }
            />

            <Route element={<PublicOnlyRoute />}>
                <Route path="/login" element={<Login />} />
                <Route path="/sign-up" element={<SignUp />} />
                <Route path={paths.auth.forgotPassword} element={<ForgotPasswordPage />} />
            </Route>

            {/* Public Customer Feedback form — shareable, no login / no app layout */}
            <Route
                path={paths.services.feedbackForm}
                element={
                    <RouteWrapper>
                        <Public_CustomerFeedbackForm />
                    </RouteWrapper>
                }
            />

            {/* Public notification detail — signed WhatsApp/email link, no login */}
            <Route
                path={paths.notify.route}
                element={
                    <RouteWrapper>
                        <Public_NotificationDetail />
                    </RouteWrapper>
                }
            />

            {/* Short-link redirect — /n/:token resolves via API then jumps to /notify/:token */}
            <Route
                path={paths.notifyShort.route}
                element={
                    <RouteWrapper>
                        <Public_UrlRedirect />
                    </RouteWrapper>
                }
            />

            {/* Public route for verifying clickable citation badges & extraction preview */}
            <Route
                path="/extraction-preview-demo"
                element={
                    <RouteWrapper>
                        <ExtractionPreviewDemoPage />
                    </RouteWrapper>
                }
            />

            {/* ==================== PROTECTED ROUTES ==================== */}
            <Route element={<ProtectedRoute />}>
                <Route element={<FieldGate />}>
                    <Route
                        element={
                            <ProfileProvider>
                                <DashboardLayout />
                            </ProfileProvider>
                        }
                    >
                        {/* Dashboard */}
                        <Route path="/" element={<Dashboard />} />
                        <Route path="/dashboard" element={<Navigate to="/" replace />} />

                        {/* Profile (incl. employee complaint pages) */}
                        <Route path="/profile/*" element={<ProfileRoutes />} />

                        <Route
                            path="training/*"
                            element={
                                <RouteWrapper>
                                    <TrainingRoutes />
                                </RouteWrapper>
                            }
                        />

                        {/* Integrations */}
                        <Route
                            path="integrations/*"
                            element={
                                <RouteWrapper>
                                    <IntegrationsRoutes />
                                </RouteWrapper>
                            }
                        />

                        {/* Tendering */}
                        <Route
                            path="tendering/*"
                            element={
                                <RouteWrapper>
                                    <TenderingRoutes />
                                </RouteWrapper>
                            }
                        />

                        {/* Operations */}
                        <Route
                            path="operations/*"
                            element={
                                <RouteWrapper>
                                    <OperationsRoutes />
                                </RouteWrapper>
                            }
                        />

                        {/* Services */}
                        <Route
                            path="services/*"
                            element={
                                <RouteWrapper>
                                    <ServicesRoutes />
                                </RouteWrapper>
                            }
                        />

                        {/* BI Dashboard */}
                        <Route
                            path="bi-dashboard/*"
                            element={
                                <RouteWrapper>
                                    <BIDashboardRoutes />
                                </RouteWrapper>
                            }
                        />

                        {/* Accounts */}
                        <Route
                            path="accounts/*"
                            element={
                                <RouteWrapper>
                                    <AccountsRoutes />
                                </RouteWrapper>
                            }
                        />

                        {/* CRM */}
                        <Route
                            path="crm/*"
                            element={
                                <RouteWrapper>
                                    <CRMRoutes />
                                </RouteWrapper>
                            }
                        />

                        {/* Performance */}
                        <Route
                            path="performance/*"
                            element={
                                <RouteWrapper>
                                    <PerformanceRoutes />
                                </RouteWrapper>
                            }
                        />

                        {/* Master Data */}
                        <Route
                            path="master/*"
                            element={
                                <RouteWrapper>
                                    <MasterRoutes />
                                </RouteWrapper>
                            }
                        />

                        {/* Shared */}
                        <Route
                            path="shared/*"
                            element={
                                <RouteWrapper>
                                    <SharedRoutes />
                                </RouteWrapper>
                            }
                        />

                        {/* Document Dashboard */}
                        <Route
                            path="document-dashboard/*"
                            element={
                                <RouteWrapper>
                                    <DocumentDashboardRoutes />
                                </RouteWrapper>
                            }
                        />

                        {/* HRMS Dashboard */}
                        <Route
                            path="hrms/*"
                            element={
                                <RouteWrapper>
                                    <HrmsRoutes />
                                </RouteWrapper>
                            }
                        />

                        {/* System Health (direct URL only, not in sidebar) */}
                        <Route
                            path="system-health/*"
                            element={
                                <RouteWrapper>
                                    <SystemRoutes />
                                </RouteWrapper>
                            }
                        />

                        {/* Queue Monitoring */}
                        <Route
                            path="queue-monitoring/*"
                            element={
                                <RouteWrapper>
                                    <QueueMonitoringRoutes />
                                </RouteWrapper>
                            }
                        />
                    </Route>
                </Route>
            </Route>

            {/* ==================== 404 FALLBACK ==================== */}
            <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
    );
}
