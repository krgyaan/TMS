import { useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { useCurrentUser } from "@/hooks/api/useAuth";
import { getRecruitmentRolePermissions, resolveRecruitmentRole } from "../permissions";
import { useRecruitmentMasterOptions, useRecruitmentMutations, useRecruitmentVacancyDetail } from "../useRecruitment";
import { VacancyViewPage } from "../components/VacancyViewPage";
import { VacancyDrawerForms, type VacancyDrawerState } from "../components/VacancyDrawerForms";
import { StatusPill } from "../components/StatusPill";

export default function RecruitmentVacancyDetailPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const location = useLocation();
    const backTo =
        (location.state as { backTo?: string } | null)?.backTo ||
        "/hrms/recruitment?tab=vacancies";

    const { data: currentUser } = useCurrentUser();
    const activeRole = resolveRecruitmentRole(currentUser);
    const perms = getRecruitmentRolePermissions(activeRole);

    const { data, isLoading, error } = useRecruitmentVacancyDetail(id);
    const { employeeOptions, hrOptions } = useRecruitmentMasterOptions();
    const mutations = useRecruitmentMutations();

    const [vacancyDrawer, setVacancyDrawer] = useState<VacancyDrawerState>({ type: "closed" });

    if (isLoading && !data) {
        return (
            <Card>
                <CardContent className="flex items-center justify-center py-20 text-sm text-muted-foreground">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Loading vacancy…
                </CardContent>
            </Card>
        );
    }

    if (error || !data?.vacancy) {
        return (
            <Card>
                <CardContent className="space-y-4 py-12 text-center">
                    <p className="text-sm text-muted-foreground">Vacancy not found.</p>
                    <Button variant="outline" onClick={() => navigate(backTo)}>
                        <ArrowLeft className="mr-2 h-4 w-4" />
                        Back to Vacancies
                    </Button>
                </CardContent>
            </Card>
        );
    }

    const { vacancy, candidates } = data;
    const currentPath = `/hrms/recruitment/vacancies/${encodeURIComponent(vacancy.id)}`;

    return (
        <div className="space-y-4">
            <Card>
                <CardContent className="pt-6">
                    <VacancyViewPage
                        vacancy={vacancy}
                        candidates={candidates}
                        canManage={perms.canManageVacancies}
                        onBack={() => navigate(backTo)}
                        onOpenDrawer={setVacancyDrawer}
                        onAddCandidateForVacancy={vacId =>
                            navigate(`/hrms/recruitment?tab=candidates&presetVacancyId=${encodeURIComponent(vacId)}`)
                        }
                        onNavigateToCandidatesWithFilter={(vacId, stageBucket) =>
                            navigate(
                                `/hrms/recruitment?tab=candidates&filterVacancyId=${encodeURIComponent(vacId)}&filterStage=${encodeURIComponent(stageBucket)}`
                            )
                        }
                        onAddNote={note => mutations.addVacancyNote.mutate({ vacancyId: vacancy.id, note })}
                    />
                </CardContent>
            </Card>

            <Card>
                <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                        <CardTitle className="text-base">
                            Candidates Applied ({candidates.length})
                        </CardTitle>
                    </div>
                </CardHeader>
                <CardContent>
                    {candidates.length === 0 ? (
                        <p className="py-6 text-center text-sm text-muted-foreground">
                            No candidates have been added to this vacancy yet.
                        </p>
                    ) : (
                        <div className="rounded-md border">
                            <Table>
                                <TableHeader>
                                    <TableRow className="bg-muted/40">
                                        <TableHead>Candidate</TableHead>
                                        <TableHead>Score</TableHead>
                                        <TableHead>Consolidated Status</TableHead>
                                        <TableHead>Next Follow-up</TableHead>
                                        <TableHead className="text-right">Action</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {candidates.map(c => (
                                        <TableRow
                                            key={c.id}
                                            className="cursor-pointer"
                                            onClick={() =>
                                                navigate(`/hrms/recruitment/candidates/${encodeURIComponent(c.id)}`, {
                                                    state: { backTo: currentPath },
                                                })
                                            }
                                        >
                                            <TableCell>
                                                <div className="font-medium">{c.candidateName}</div>
                                                <div className="text-xs text-muted-foreground">
                                                    {c.candidateCode}
                                                    {c.contactNo ? ` · ${c.contactNo}` : ""}
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                {c.screening ? (
                                                    <Badge variant="secondary" className="tabular-nums">
                                                        {c.screening.overallScore.toFixed(1)} / 5
                                                    </Badge>
                                                ) : (
                                                    <span className="text-xs text-muted-foreground">Pending</span>
                                                )}
                                            </TableCell>
                                            <TableCell>
                                                <StatusPill status={c.currentStatus} />
                                            </TableCell>
                                            <TableCell className="text-xs text-muted-foreground">
                                                {c.nextAction || "—"}
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <Button size="sm" variant="outline" className="gap-1">
                                                    Open <ArrowRight className="h-3.5 w-3.5" />
                                                </Button>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                    )}
                </CardContent>
            </Card>

            <VacancyDrawerForms
                drawer={vacancyDrawer}
                onClose={() => setVacancyDrawer({ type: "closed" })}
                vacancies={[vacancy]}
                candidates={candidates}
                functionOptions={[vacancy.functionName]}
                employeeOptions={employeeOptions}
                hrOptions={hrOptions}
                mutations={mutations}
                onSendHoldWhatsApp={() => {}}
            />
        </div>
    );
}
