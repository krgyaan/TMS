import { paths } from "@/app/routes/paths";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useAuth } from "@/contexts/AuthContext";
import { AlertCircle } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { BasicDetailBatchForm } from "./components/BasicDetailBatchForm";
import { BasicDetailForm } from "./components/BasicDetailForm";

const BasicDetailCreatePage = () => {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const { isAdmin, isSuperUser } = useAuth();
    const tenderId = searchParams.get("tenderId");

    if (tenderId) {
        return (
            <div className="flex flex-col gap-4">
                <BasicDetailBatchForm />
            </div>
        );
    }

    if (!(isAdmin || isSuperUser)) {
        return (
            <div className="flex flex-col gap-4">
                <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>Basic details require a linked tender</AlertTitle>
                    <AlertDescription className="mt-2 space-y-3">
                        <p className="text-sm">
                            Basic details can only be created from a won tender or enquiry. Open the Result Dashboard and use the Basic Details action on a won tender.
                        </p>
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={() => navigate(paths.operations.woBasicDetailListPage)}
                        >
                            Back to Basic Details
                        </Button>
                    </AlertDescription>
                </Alert>
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-4">
            <BasicDetailForm mode="create" />
        </div>
    );
};

export default BasicDetailCreatePage;
