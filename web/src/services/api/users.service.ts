import { BaseApiService } from "./base.service";
import type { User, CreateUserDto, UpdateUserDto, AssignPermissionsDto, BulkAssignPermissionsDto, BulkAssignPermissionsResult, UserPermission, UpcomingBirthday } from "@/types/api.types";

class UsersService extends BaseApiService {
    constructor() {
        super("/users");
    }

    async getAll(): Promise<User[]> {
        return this.get<User[]>();
    }

    async getById(id: number): Promise<User> {
        return this.get<User>(`/${id}`);
    }

    async create(data: CreateUserDto): Promise<User> {
        return this.post("", data);
    }

    async getGenerateInfo(email?: string): Promise<{ employeeCode: string; username: string }> {
        const params = email ? `?email=${encodeURIComponent(email)}` : "";
        return this.get<{ employeeCode: string; username: string }>(`/generate-info${params}`);
    }

    async update(id: number, data: UpdateUserDto): Promise<User> {
        return this.patch<User>(`/${id}`, data);
    }

    async deleteUser(id: number): Promise<void> {
        return this.delete<void>(`/${id}`);
    }

    // User Permissions
    async getUserPermissions(id: number): Promise<UserPermission[]> {
        return this.get<UserPermission[]>(`/${id}/permissions`);
    }

    async assignPermissions(id: number, data: AssignPermissionsDto): Promise<{ message: string }> {
        return this.post<{ message: string }>(`/${id}/permissions`, data);
    }

    async updateUserPermissions(id: number, data: AssignPermissionsDto): Promise<{ message: string }> {
        return this.patch<{ message: string }>(`/${id}/permissions`, data);
    }

    async bulkAssignPermissions(data: BulkAssignPermissionsDto): Promise<BulkAssignPermissionsResult> {
        return this.post<BulkAssignPermissionsResult>("/bulk-permissions", data);
    }

    async removeUserPermission(userId: number, permissionId: number): Promise<void> {
        return this.delete<void>(`/${userId}/permissions/${permissionId}`);
    }

    async getTeamMembers(teamId: number): Promise<User[]> {
        return this.get<User[]>(`/team/${teamId}/members`);
    }

    async getUsersByRole(roleId: number): Promise<User[]> {
        return this.get<User[]>(`/by-role/${roleId}`);
    }

    async getUsersOfOps(team?: number): Promise<User[]> {
        // Only add ?team= if it's a valid number
        const params = (team !== undefined && !isNaN(team)) ? `?team=${team}` : "";
        return this.get<User[]>(`/of-ops${params}`);
    }

    async getUpcomingBirthdays(days = 3): Promise<UpcomingBirthday[]> {
        return this.get<UpcomingBirthday[]>(`/birthdays?days=${days}`);
    }
}

export const usersService = new UsersService();
