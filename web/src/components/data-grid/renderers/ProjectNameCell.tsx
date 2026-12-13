import type { CustomCellRendererProps } from "ag-grid-react";

type ProjectNameData = {
    projectName?: string | null;
    projectCode?: string | null;
};

export function ProjectNameCell<TData extends ProjectNameData>(
    params: CustomCellRendererProps<TData>
) {
    const data = params.data;

    if (!data) return null;

    return (
        <div className="flex flex-col gap-0.5">
            <p className="text-xs">{data.projectName || "-"}</p>
            <p className="text-xs text-[10px] text-muted-foreground truncate">{data.projectCode || "—"}</p>
        </div>
    );
    
}

export default ProjectNameCell;
