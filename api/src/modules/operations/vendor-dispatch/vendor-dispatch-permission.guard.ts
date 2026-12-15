import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";

import type { ValidatedUser } from "@/modules/auth/strategies/jwt.strategy";
import { PermissionService } from "@/modules/auth/services/permission.service";
import { parseVendorDocType } from "./vendor-contacts.util";

const DOC_MODULES = {
    po: ["accounts.purchase-orders", "ops.purchase-orders"],
    vwo: ["accounts.vendor-work-orders", "ops.vendor-work-orders"],
    si: ["accounts.sale-invoices", "ops.sale-invoices"],
} as const;

/**
 * Resolves the permission pair from the validated `:docType` route param so a
 * VWO request can never be authorized by PO permissions (or vice versa).
 */
@Injectable()
export class VendorDispatchPermissionGuard implements CanActivate {
    constructor(private readonly permissionService: PermissionService) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const request = context.switchToHttp().getRequest();
        const user = request.user as ValidatedUser | undefined;
        if (!user) {
            throw new ForbiddenException("Not authenticated");
        }

        const docType = parseVendorDocType(request.params?.docType);
        const action = request.method === "GET" ? "read" : "approve";
        const checks = DOC_MODULES[docType].map(module => ({ module, action }));

        const allowed = await this.permissionService.hasAnyPermission(
            {
                userId: user.sub,
                roleId: user.roleId,
                roleName: user.role,
                teamId: user.teamId,
                dataScope: user.dataScope,
            },
            checks
        );

        if (!allowed) {
            throw new ForbiddenException(
                `Missing required permission. Required one of: ${checks
                    .map(check => `${check.module}:${check.action}`)
                    .join(", ")}`
            );
        }
        return true;
    }
}
