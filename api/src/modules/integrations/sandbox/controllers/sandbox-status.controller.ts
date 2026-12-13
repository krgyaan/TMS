import { Controller, Get, UseGuards } from "@nestjs/common";
import { CanRead } from "@/modules/auth/decorators";
import { JwtAuthGuard } from "@/modules/auth/guards/jwt-auth.guard";
import { PermissionGuard } from "@/modules/auth/guards/permission.guard";
import { SandboxStatusService } from "../sandbox-status.service";

@Controller("sandbox")
@UseGuards(JwtAuthGuard, PermissionGuard)
export class SandboxStatusController {
    constructor(private readonly statusService: SandboxStatusService) {}

    @Get("status")
    @CanRead("integrations")
    async status() {
        return this.statusService.getStatus();
    }
}
