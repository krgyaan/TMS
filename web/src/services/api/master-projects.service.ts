// src/api/projectsMaster.api.ts
import { projectMasterService } from "./projects-master.service";

export interface ProjectMaster {
    id: number;
    projectName: string;
    projectCode: string;
    // add other fields from your DB schema
}

const toProjectMaster = (project: {
    id: number;
    projectName: string | null;
    projectCode: string | null;
}): ProjectMaster => ({
    id: project.id,
    projectName: project.projectName ?? `Project ${project.id}`,
    projectCode: project.projectCode ?? "",
});

export const fetchAllProjectsMaster = async (): Promise<ProjectMaster[]> => {
    const { data } = await projectMasterService.getAll({ page: 1, limit: 500 });
    return data.map(toProjectMaster);
};

export const fetchProjectMasterById = async (id: number): Promise<ProjectMaster> => {
    const project = await projectMasterService.getById(id);
    return toProjectMaster(project);
};
