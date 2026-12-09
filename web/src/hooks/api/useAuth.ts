import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { authService } from "@/services/api";
import { handleQueryError } from "@/lib/react-query";
import { toast } from "sonner";
import { useLocation, useNavigate } from "react-router-dom";
import { setStoredUser, clearAuthSession, getStoredUser } from "@/lib/auth";
import { flushSync } from "react-dom";
import type { AuthUser } from "@/types/auth.types";

export const authKeys = {
    currentUser: ["auth", "currentUser"] as const,
    googleUrl: ["auth", "googleUrl"] as const,
};

export const useCurrentUser = () => {
    return useQuery({
        queryKey: authKeys.currentUser,
        queryFn: async (): Promise<AuthUser | null> => {
            try {
                const response = await authService.getCurrentUser();
                const user = response.user;
                setStoredUser(user);
                return user;
            } catch {
                clearAuthSession();
                return null;
            }
        },
        retry: false,
        staleTime: 5 * 60 * 1000, // 5 minutes
        refetchOnWindowFocus: false, // Prevent refetch when tab becomes active
        refetchOnReconnect: false, // Prevent refetch on network reconnect
        initialData: () => getStoredUser(),
    });
};

export const useLogin = (redirectTo: string = "/") => {
    const navigate = useNavigate();
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ email, password }: { email: string; password: string }) => authService.login(email, password),
        onSuccess: async data => {
            const user = data.user;

            // Never reuse query caches from a previous user/session when a new
            // login begins without an explicit logout. In-flight queries are
            // cancelled first so a late response cannot repopulate the cache
            // after it has been cleared. (This does not abort the HTTP request
            // itself, and it does not cancel pending mutations.)
            await queryClient.cancelQueries();
            queryClient.removeQueries();
            setStoredUser(user);
            queryClient.setQueryData(authKeys.currentUser, user);

            console.log("✅ Login successful");
            console.log("   User:", user.name);

            toast.success(`Welcome back, ${user.name}!`);

            // Clean up stored redirect URL and navigate
            sessionStorage.removeItem("auth_redirect");
            navigate(redirectTo, { replace: true });
        },
        onError: error => {
            console.error("❌ Login failed:", error);
            toast.error(handleQueryError(error));
        },
    });
};

export const useGoogleAuthUrl = () => {
    return useQuery({
        queryKey: authKeys.googleUrl,
        queryFn: () => authService.getGoogleAuthUrl(),
        enabled: false,
        staleTime: 4 * 60 * 1000, // URL valid for ~5 mins
    });
};

export const useGoogleLogin = () => {
    const { refetch } = useGoogleAuthUrl();

    return useMutation({
        mutationFn: async () => {
            const result = await refetch();
            if (result.data?.url) {
                window.location.href = result.data.url;
            }
            return result.data;
        },
        onError: error => {
            console.error("❌ Failed to get Google auth URL:", error);
            toast.error("Failed to initiate Google sign-in");
        },
    });
};

export const useLogout = () => {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const location = useLocation();

    return useMutation({
        mutationFn: () => {
            return authService.logout();
        },
        onMutate: () => {
            // Store current URL for redirect after re-login
            const currentPath = location.pathname + location.search;

            if (currentPath !== '/') {
                sessionStorage.setItem('auth_redirect', currentPath);
            }
        },
        onSuccess: () => {
            clearAuthSession();
            queryClient.cancelQueries();
            flushSync(() => navigate("/login", { replace: true }));
            queryClient.clear();
            toast.success("Logged out successfully");
        },
        onError: error => {
            console.error("❌ Logout failed:", error);
            clearAuthSession();
            queryClient.cancelQueries();
            flushSync(() => navigate("/login", { replace: true }));
            queryClient.clear();
        },
    });
};

export const useRefreshSession = () => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: () => authService.refreshSession(),
        onSuccess: data => {
            setStoredUser(data.user);
            queryClient.setQueryData(authKeys.currentUser, data.user);
            console.log("✅ Session refreshed");
        },
        onError: error => {
            console.error("❌ Session refresh failed:", error);
        },
    });
};

export const useForgotPassword = () => {
    return useMutation({
        mutationFn: (email: string) => authService.forgotPassword(email),
        onSuccess: data => {
            toast.success(data.message || "OTP sent to your email");
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useVerifyOtp = () => {
    return useMutation({
        mutationFn: ({ email, otp }: { email: string; otp: string }) => authService.verifyOtp(email, otp),
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useResetPassword = () => {
    return useMutation({
        mutationFn: ({ token, newPassword }: { token: string; newPassword: string }) =>
            authService.resetPassword(token, newPassword),
        onSuccess: data => {
            toast.success(data.message || "Password updated successfully");
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};

export const useChangePassword = () => {
    return useMutation({
        mutationFn: ({ currentPassword, newPassword }: { currentPassword: string; newPassword: string }) =>
            authService.changePassword(currentPassword, newPassword),
        onSuccess: data => {
            toast.success(data.message || "Password updated successfully");
        },
        onError: error => {
            toast.error(handleQueryError(error));
        },
    });
};
