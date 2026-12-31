import { Inject, Injectable, NotFoundException, ForbiddenException } from "@nestjs/common";

import { hash, verify } from "argon2";
import { and, eq, isNull, isNotNull, inArray, asc, sql, or, aliasedTable } from "drizzle-orm";
import { DRIZZLE } from "@db/database.module";
import type { DbInstance } from "@db";
import { users, type NewUser, type User } from "@db/schemas/auth/users.schema";
import { userProfiles } from "@db/schemas/auth/user-profiles.schema";
import { userPermissions } from "@db/schemas/auth/user-permissions.schema";
import { rolePermissions } from "@db/schemas/auth/role-permissions.schema";
import { roles } from "@db/schemas/auth/roles.schema";
import { permissions } from "@db/schemas/auth/permissions.schema";
import { teams } from "@db/schemas/master/teams.schema";

const subTeams = aliasedTable(teams, 'sub_teams');
import { RoleName, DataScope, getDataScope, canSwitchTeams } from "@/common/constants/roles.constant";
import { PermissionService } from "@/modules/auth/services/permission.service";
import { oauthAccounts } from "@/db/schemas";

export type SafeUser = Pick<User, "id" | "name" | "email" | "username" | "mobile" | "team" | "isActive" | "createdAt" | "updatedAt">;

export type UserProfileSummary = {
    id: number;
    userId: number;
    firstName?: string | null;
    lastName?: string | null;
    dateOfBirth?: Date | string | null;
    gender?: string | null;
    employeeCode?: string | null;
    designationId?: number | null;
    primaryTeamId?: number | null;
    profilePhoto : string | null;
    googlePhoto : string | null;
    oldTeamId?: number | null;
    altEmail?: string | null;
    aadharNumber?: string | null;
    emergencyContactName?: string | null;
    emergencyContactPhone?: string | null;
    image?: string | null;
    signature?: string | null;
    dateOfJoining?: Date | string | null;
    dateOfExit?: Date | string | null;
    timezone?: string | null;
    locale?: string | null;
    createdAt?: Date | string | null;
    updatedAt?: Date | string | null;
};

// NEW: Role information type
export type UserRoleInfo = {
    id: number;
    name: string;
    dataScope: DataScope;
    canSwitchTeams: boolean;
};

// UPDATED: Include role in UserWithRelations
export type UserWithRelations = Omit<SafeUser, "team"> & {
    profile: UserProfileSummary | null;
    team: { id: number; name: string | null } | null;
    subTeam: { id: number; name: string | null } | null;
    role: UserRoleInfo | null; // NEW
};

export type UpcomingBirthday = {
    userId: number;
    name: string;
    photo: string | null;
    teamName: string | null;
    birthday: string; // MM-DD (year intentionally omitted)
    daysUntil: number;
    isToday: boolean;
};

const BIRTHDAY_TIME_ZONE = "Asia/Kolkata";
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function getCalendarDateInTimeZone(timeZone: string, date = new Date()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(date);

    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
    return { year: get("year"), month: get("month"), day: get("day") };
}

function isLeapYear(year: number) {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function toUtcDay(year: number, month: number, day: number) {
    return Date.UTC(year, month - 1, day);
}

function parseBirthdayMonthDay(value: string | Date | null): { month: number; day: number } | null {
    if (!value) return null;

    if (typeof value === "string") {
        const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
        if (!match) return null;
        return { month: Number(match[2]), day: Number(match[3]) };
    }

    return { month: value.getUTCMonth() + 1, day: value.getUTCDate() };
}

function resolveUpcomingBirthday(month: number, day: number, today: { year: number; month: number; day: number }) {
    const candidateForYear = (year: number) => {
        // Treat Feb 29 birthdays as Feb 28 in non-leap years.
        const safeDay = month === 2 && day === 29 && !isLeapYear(year) ? 28 : day;
        return toUtcDay(year, month, safeDay);
    };

    const todayUtc = toUtcDay(today.year, today.month, today.day);
    let candidate = candidateForYear(today.year);
    if (candidate < todayUtc) {
        candidate = candidateForYear(today.year + 1);
    }

    return Math.round((candidate - todayUtc) / MS_PER_DAY);
}

// NEW: Type for JWT payload enrichment
export type UserAuthInfo = {
    userId: number;
    email: string;
    roleName: string | null;
    roleId: number | null;
    primaryTeamId: number | null;
    oldTeamId: number | null;
    dataScope: DataScope;
    canSwitchTeams: boolean;
    permissions: string[];
};

@Injectable()
export class UsersService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly permissionService: PermissionService,
    ) {}

    // UPDATED: Include role in base query
    private baseUserQuery() {
        return this.db
            .select({
                // User fields
                id: users.id,
                name: users.name,
                email: users.email,
                username: users.username,
                oldTeamId: users.team,
                mobile: users.mobile,
                isActive: users.isActive,
                createdAt: users.createdAt,
                updatedAt: users.updatedAt,
                // Profile fields
                profileId: userProfiles.id,
                profileUserId: userProfiles.userId,
                profileFirstName: userProfiles.firstName,
                profileLastName: userProfiles.lastName,
                profileDateOfBirth: userProfiles.dateOfBirth,
                profileGender: userProfiles.gender,
                profileEmployeeCode: userProfiles.employeeCode,
                profileAltEmail: userProfiles.altEmail,
                profileEmergencyContactName: userProfiles.emergencyContactName,
                profileEmergencyContactPhone: userProfiles.emergencyContactPhone,
                profilePhoto: userProfiles.image,
                profileSignature: userProfiles.signature,
                profileDateOfJoining: userProfiles.dateOfJoining,
                profileDateOfExit: userProfiles.dateOfExit,
                profileTimezone: userProfiles.timezone,
                profileLocale: userProfiles.locale,
                profileMiddleName: userProfiles.middleName,
                profilePhone: userProfiles.phone,
                profileMaritalStatus: userProfiles.maritalStatus,
                profileNationality: userProfiles.nationality,
                profileAadharNumber: userProfiles.aadharNumber,
                profilePanNumber: userProfiles.panNumber,
                profilePfNumber: userProfiles.pfNumber,
                profileLinkedinProfile: userProfiles.linkedinProfile,
                profileBloodGroup: userProfiles.bloodGroup,
                profileCurrentAddress: userProfiles.currentAddress,
                profilePermanentAddress: userProfiles.permanentAddress,
                profileEmergencyContact: userProfiles.emergencyContact,
                profileCompleted: userProfiles.profileCompleted,
                profileCreatedAt: userProfiles.createdAt,
                profileUpdatedAt: userProfiles.updatedAt,
                // Team fields
                teamId: teams.id,
                teamName: teams.name,
                primaryTeamId: sql<number | null>`COALESCE(${users.primaryTeamId}, ${users.team})::int`,
                subTeamId: subTeams.id,
                subTeamName: subTeams.name,
                // Role fields (NEW)
                roleId: roles.id,
                roleName: roles.name,
                googlePhoto : oauthAccounts.avatar
            })
            .from(users)
            .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
            .leftJoin(teams, eq(teams.id, sql<number>`COALESCE(${users.primaryTeamId}, ${users.team})`))
            .leftJoin(subTeams, eq(subTeams.id, users.team))
            .leftJoin(roles, eq(roles.id, users.roleId))
            .leftJoin(oauthAccounts, eq(oauthAccounts.userId, users.id));
    }

    // UPDATED: Include role in mapping
    private mapUserRow(row: any): UserWithRelations {
        const profile = row.profileId
            ? {
                  id: row.profileId,
                  userId: row.profileUserId,
                  firstName: row.profileFirstName,
                  lastName: row.profileLastName,
                  profilePhoto: row.profilePhoto,
                  googlePhoto: row.googlePhoto,
                  dateOfBirth: row.profileDateOfBirth,
                  gender: row.profileGender,
                  employeeCode: row.profileEmployeeCode,
                  oldTeamId: row.team,
                  altEmail: row.profileAltEmail,
                  emergencyContactName: row.profileEmergencyContactName,
                  emergencyContactPhone: row.profileEmergencyContactPhone,
                  signature: row.profileSignature,
                  dateOfJoining: row.profileDateOfJoining,
                  dateOfExit: row.profileDateOfExit,
                  timezone: row.profileTimezone,
                  locale: row.profileLocale,
                  middleName: row.profileMiddleName,
                  phone: row.profilePhone,
                  maritalStatus: row.profileMaritalStatus,
                  nationality: row.profileNationality,
                  aadharNumber: row.profileAadharNumber,
                  panNumber: row.profilePanNumber,
                  pfNumber: row.profilePfNumber,
                  linkedinProfile: row.profileLinkedinProfile,
                  bloodGroup: row.profileBloodGroup,
                  currentAddress: row.profileCurrentAddress,
                  permanentAddress: row.profilePermanentAddress,
                  emergencyContact: row.profileEmergencyContact,
                  profileCompleted: row.profileCompleted ?? false,
                  createdAt: row.profileCreatedAt,
                  updatedAt: row.profileUpdatedAt,
              }
            : null;

        const team =
            row.teamId != null
                ? {
                      id: row.teamId,
                      name: row.teamName,
                  }
                : null;

        const subTeam =
            row.subTeamId != null && row.subTeamId !== row.teamId
                ? {
                      id: row.subTeamId,
                      name: row.subTeamName,
                  }
                : null;

        // NEW: Map role with computed properties
        const role: UserRoleInfo | null =
            row.roleId != null
                ? {
                      id: row.roleId,
                      name: row.roleName,
                      dataScope: getDataScope(row.roleName),
                      canSwitchTeams: canSwitchTeams(row.roleName),
                  }
                : null;

        return {
            id: row.id,
            name: row.name,
            email: row.email,
            username: row.username,
            mobile: row.mobile,
            isActive: row.isActive,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
            profile,
            team,
            subTeam,
            role, // NEW
        };
    }

    // NEW: Get user auth info for JWT and guards
    async getUserAuthInfo(userId: number): Promise<UserAuthInfo | null> {
        const rows = await this.db
            .select({
                userId: users.id,
                email: users.email,
                roleName: roles.name,
                roleId: roles.id,
                primaryTeamId: sql<number | null>`COALESCE(${users.primaryTeamId}, ${users.team})::int`,
                oldTeamId: users.team,
                permissionModule: permissions.module,
                permissionAction : permissions.action,
            })
            .from(users)
            .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
            .leftJoin(roles, eq(roles.id, users.roleId))
            .leftJoin(userPermissions, eq(userPermissions.userId, users.id))
            .leftJoin(permissions, eq(permissions.id, userPermissions.permissionId))
            .where(and(eq(users.id, userId), isNull(users.deletedAt)));

            if (!rows.length) return null;

            const base = rows[0];

            // ✅ Build permission strings: "module:action"
            const permissionsList = [
                ...new Set(
                    rows
                        .filter(
                            (row) =>
                                row.permissionModule !== null &&
                                row.permissionAction !== null
                        )
                        .map(
                            (row) =>
                                `${row.permissionModule}:${row.permissionAction}`
                        )
                ),
            ];

            return {
                userId: base.userId,
                email: base.email,
                roleName: base.roleName,
                roleId: base.roleId,
                primaryTeamId: base.primaryTeamId,
                oldTeamId: base.oldTeamId,
                dataScope: getDataScope(base.roleName ?? ""),
                canSwitchTeams: canSwitchTeams(base.roleName ?? ""),
                permissions: permissionsList,
            };
    }

    async assignRole(userId: number, roleId: number): Promise<void> {
        const user = await this.findById(userId);
        if (!user) {
            throw new NotFoundException(`User with ID ${userId} not found`);
        }

        const role = await this.db.select().from(roles).where(eq(roles.id, roleId)).limit(1);
        if (!role[0]) {
            throw new NotFoundException(`Role with ID ${roleId} not found`);
        }

        await this.db.update(users).set({ roleId, updatedAt: new Date() }).where(eq(users.id, userId));
        await this.permissionService.refreshUserOverrides(userId);
    }

    async getUserRole(userId: number): Promise<{ id: number; name: string } | null> {
        const [user] = await this.db
            .select({ roleId: users.roleId })
            .from(users)
            .where(and(eq(users.id, userId), isNull(users.deletedAt)))
            .limit(1);
        if (!user?.roleId) return null;
        const [role] = await this.db
            .select({ id: roles.id, name: roles.name })
            .from(roles)
            .where(eq(roles.id, user.roleId))
            .limit(1);
        return role ?? null;
    }

    // NEW: Assign permissions to user (bulk) - replaces ALL user permissions with the given set.
    // An empty set clears all permissions.
    async assignPermissions(userId: number, permissionIds: number[], granted: boolean[]): Promise<void> {
        // Verify user exists
        const user = await this.findById(userId);
        if (!user) {
            throw new NotFoundException(`User with ID ${userId} not found`);
        }

        if (permissionIds.length !== granted.length) {
            throw new Error("permissionIds and granted arrays must have the same length");
        }

        // Verify permissions exist
        const existingPermissions = await this.db.select().from(permissions).where(inArray(permissions.id, permissionIds));

        if (existingPermissions.length !== permissionIds.length) {
            throw new NotFoundException("One or more permissions not found");
        }

        await this.db.transaction(async (tx) => {
            // Delete ALL existing user permissions (full replace)
            await tx.delete(userPermissions).where(eq(userPermissions.userId, userId));

            // Insert the new set of permissions
            if (permissionIds.length > 0) {
                const values = permissionIds.map((permissionId, index) => ({
                    userId,
                    permissionId,
                    granted: granted[index],
                }));

                await tx.insert(userPermissions).values(values);
            }
        });

        await this.permissionService.refreshUserOverrides(userId);
    }

    // Bulk upsert permissions for multiple users at once (additive; preserves unrelated overrides).
    async bulkAssignPermissions(
        userIds: number[],
        permissionsInput: Array<{ permissionId: number; granted: boolean }>
    ): Promise<{ usersUpdated: number; permissionsAssigned: number }> {
        const uniqueUserIds = Array.from(new Set(userIds));
        const permissionMap = new Map<number, boolean>();
        for (const entry of permissionsInput) {
            permissionMap.set(entry.permissionId, entry.granted);
        }
        const permissionIds = Array.from(permissionMap.keys());

        const existingUsers = await this.db
            .select({ id: users.id })
            .from(users)
            .where(and(inArray(users.id, uniqueUserIds), isNull(users.deletedAt)));

        if (existingUsers.length !== uniqueUserIds.length) {
            throw new NotFoundException("One or more users not found");
        }

        const existingPermissions = await this.db
            .select({ id: permissions.id })
            .from(permissions)
            .where(inArray(permissions.id, permissionIds));

        if (existingPermissions.length !== permissionIds.length) {
            throw new NotFoundException("One or more permissions not found");
        }

        const values = uniqueUserIds.flatMap(userId =>
            permissionIds.map(permissionId => ({
                userId,
                permissionId,
                granted: permissionMap.get(permissionId)!,
            }))
        );

        if (values.length > 0) {
            await this.db.transaction(async tx => {
                await tx
                    .insert(userPermissions)
                    .values(values)
                    .onConflictDoUpdate({
                        target: [userPermissions.userId, userPermissions.permissionId],
                        set: {
                            granted: sql`excluded.granted`,
                            updatedAt: sql`now()`,
                        },
                    });
            });
        }

        await Promise.all(uniqueUserIds.map(userId => this.permissionService.refreshUserOverrides(userId)));

        return {
            usersUpdated: uniqueUserIds.length,
            permissionsAssigned: permissionIds.length,
        };
    }

    // NEW: Get user's permissions with granted/denied status
    async getUserPermissions(userId: number): Promise<
        Array<{
            id: number;
            permissionId: number;
            module: string;
            action: string;
            description: string | null;
            granted: boolean;
        }>
    > {
        const result = await this.db
            .select({
                id: userPermissions.id,
                permissionId: userPermissions.permissionId,
                module: permissions.module,
                action: permissions.action,
                description: permissions.description,
                granted: userPermissions.granted,
            })
            .from(userPermissions)
            .innerJoin(permissions, eq(permissions.id, userPermissions.permissionId))
            .where(eq(userPermissions.userId, userId));

        return result;
    }

    // NEW: Remove user permission override
    async removeUserPermission(userId: number, permissionId: number): Promise<void> {
        const result = await this.db
            .delete(userPermissions)
            .where(and(eq(userPermissions.userId, userId), eq(userPermissions.permissionId, permissionId)))
            .returning();

        if (result.length === 0) {
            throw new NotFoundException(`User permission override not found for user ${userId} and permission ${permissionId}`);
        }

        await this.permissionService.refreshUserOverrides(userId);
    }

    // NEW: Get role by name
    async getRoleByName(name: string): Promise<{ id: number; name: string } | null> {
        const result = await this.db.select({ id: roles.id, name: roles.name }).from(roles).where(eq(roles.name, name)).limit(1);
        return result[0] ?? null;
    }

    async findAllWithRelations(): Promise<UserWithRelations[]> {
        const rows = await this.baseUserQuery().where(isNull(users.deletedAt));
        return rows.map(row => this.mapUserRow(row));
    }

    async findAll(): Promise<UserWithRelations[]> {
        return this.findAllWithRelations();
    }

    async findDetailById(id: number): Promise<UserWithRelations | null> {
        const rows = await this.baseUserQuery()
            .where(and(eq(users.id, id), isNull(users.deletedAt)))
            .limit(1);
        if (!rows[0]) {
            return null;
        }
        return this.mapUserRow(rows[0]);
    }

    async findById(id: number): Promise<User | null> {
        const result = await this.db
            .select()
            .from(users)
            .where(and(eq(users.id, id), isNull(users.deletedAt)))
            .limit(1);
        return result[0] ?? null;
    }

    async findByEmail(email: string): Promise<User | null> {
        const result = await this.db
            .select()
            .from(users)
            .where(and(eq(users.email, email.toLowerCase().trim()), isNull(users.deletedAt)))
            .limit(1);
        return result[0] ?? null;
    }

    async findByUsername(username: string): Promise<User | null> {
        const result = await this.db
            .select()
            .from(users)
            .where(and(eq(users.username, username), isNull(users.deletedAt)))
            .limit(1);
        return result[0] ?? null;
    }

    // UPDATED: sanitizeUser now returns UserWithRelations for auth
    async sanitizeUserWithRelations(userId: number): Promise<UserWithRelations | null> {
        return this.findDetailById(userId);
    }

    // Keep original for backward compatibility
    sanitizeUser(user: User): SafeUser {
        const { id, name, email, username, mobile, team, isActive, createdAt, updatedAt } = user;
        return {
            id,
            name,
            email,
            team,
            username,
            mobile,
            isActive,
            createdAt,
            updatedAt,
        };
    }

    async generateEmployeeCode(tx?: any): Promise<string> {
        const db = tx || this.db;
        const [result] = await db
            .select({ maxCode: sql<string>`MAX(employee_code)` })
            .from(userProfiles);
        const maxCode = result?.maxCode;
        let num = 0;
        if (maxCode) {
            num = parseInt(maxCode.replace('VE', ''), 10);
            if (isNaN(num)) num = 0;
        }
        return `VE${String(num + 1).padStart(3, '0')}`;
    }

    async createWithDetails(data: {
        firstName: string;
        lastName: string;
        email: string;
        username?: string | null;
        mobile?: string | null;
        password: string;
        teamId: number;
        subTeamId?: number | null;
        roleId: number;
        isActive?: boolean;
    }): Promise<User> {
        if (!data.password) {
            throw new Error("Password is required");
        }

        return this.db.transaction(async (tx) => {
            let username = data.username || data.email.split('@')[0];
            const existing = await tx
                .select({ id: users.id })
                .from(users)
                .where(eq(users.username, username))
                .limit(1);
            if (existing.length > 0) {
                username = `${username}_${Math.floor(Math.random() * 1000)}`;
            }

            const employeeCode = await this.generateEmployeeCode(tx);
            const hashed = await hash(data.password);

            const primaryTeamId = data.teamId;
            const team = data.subTeamId ?? data.teamId;

            const [user] = await tx
                .insert(users)
                .values({
                    name: `${data.firstName} ${data.lastName}`.trim(),
                    username,
                    email: data.email.toLowerCase().trim(),
                    mobile: data.mobile || null,
                    password: hashed,
                    team,
                    primaryTeamId,
                    roleId: data.roleId,
                    isActive: data.isActive ?? true,
                })
                .returning() as unknown as User[];

            await tx.insert(userProfiles).values({
                userId: user.id,
                firstName: data.firstName,
                lastName: data.lastName,
                employeeCode,
            });

            return user;
        });
    }

    async create(data: NewUser): Promise<User> {
        if (!data.password) {
            throw new Error("Password is required");
        }
        const hashed = await this.hashPassword(data.password);
        const rows = (await this.db
            .insert(users)
            .values({ ...data, password: hashed })
            .returning()) as unknown as User[];
        return rows[0];
    }

    async update(
        id: number,
        data: Partial<Pick<NewUser, "name" | "username" | "email" | "mobile" | "password" | "isActive" | "roleId">> & {
            teamId?: number;
            subTeamId?: number | null;
        },
    ): Promise<User> {
        const { teamId, subTeamId, ...rest } = data;
        const updatePayload: Partial<NewUser> = {
            ...rest,
            updatedAt: new Date(),
        };

        if (data.password) {
            updatePayload.password = await this.hashPassword(data.password);
        }

        if (teamId !== undefined) {
            updatePayload.primaryTeamId = teamId;
            updatePayload.team = subTeamId ?? teamId;
        }

        const rows = (await this.db
            .update(users)
            .set(updatePayload)
            .where(and(eq(users.id, id), isNull(users.deletedAt)))
            .returning()) as unknown as User[];

        if (!rows[0]) {
            throw new NotFoundException(`User with ID ${id} not found`);
        }

        if (data.roleId !== undefined) {
            await this.permissionService.refreshUserOverrides(id);
        }

        return rows[0];
    }

    async delete(id: number, currentUserId: number): Promise<void> {
        // Cannot delete yourself
        if (id === currentUserId) {
            throw new ForbiddenException("You cannot delete your own account");
        }

        // Get user's role to check if Super User
        const userRole = await this.getUserRole(id);
        if (userRole?.name === RoleName.SUPER_USER) {
            throw new ForbiddenException("Cannot delete Super User account");
        }

        const rows = (await this.db
            .update(users)
            .set({
                isActive: false,
                deletedAt: new Date(),
                updatedAt: new Date(),
            })
            .where(and(eq(users.id, id), isNull(users.deletedAt)))
            .returning()) as unknown as User[];

        if (!rows[0]) {
            throw new NotFoundException(`User with ID ${id} not found`);
        }
    }

    async activate(id: number): Promise<void> {
        const rows = (await this.db
            .update(users)
            .set({
                isActive: true,
                updatedAt: new Date(),
            })
            .where(and(eq(users.id, id), isNull(users.deletedAt)))
            .returning()) as unknown as User[];

        if (!rows[0]) {
            throw new NotFoundException(`User with ID ${id} not found`);
        }
    }

    async deactivate(id: number): Promise<void> {
        const rows = (await this.db
            .update(users)
            .set({
                isActive: false,
                updatedAt: new Date(),
            })
            .where(and(eq(users.id, id), isNull(users.deletedAt)))
            .returning()) as unknown as User[];

        if (!rows[0]) {
            throw new NotFoundException(`User with ID ${id} not found`);
        }
    }

    async ensureUser(id: number): Promise<User> {
        const user = await this.findById(id);
        if (!user) throw new NotFoundException("User not found");
        return user;
    }

    async verifyPassword(user: User, candidate: string): Promise<boolean> {
        if (!candidate || !user.password) {
            return false;
        }
        try {
            return await verify(user.password, candidate);
        } catch {
            return false;
        }
    }

    async updateLastLogin(userId: number): Promise<void> {
        await this.db
            .update(users)
            .set({ lastLoginAt: new Date(), updatedAt: new Date() })
            .where(and(eq(users.id, userId), isNull(users.deletedAt)));
    }

    private async hashPassword(plain: string) {
        return hash(plain);
    }

    async getUpcomingBirthdays(withinDays = 3): Promise<UpcomingBirthday[]> {
        const rows = await this.db
            .select({
                userId: users.id,
                name: users.name,
                dateOfBirth: userProfiles.dateOfBirth,
                photo: userProfiles.image,
                teamName: teams.name,
            })
            .from(users)
            .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
            .leftJoin(teams, eq(teams.id, sql<number>`COALESCE(${users.primaryTeamId}, ${users.team})`))
            .where(
                and(
                    isNull(users.deletedAt),
                    eq(users.isActive, true),
                    isNotNull(userProfiles.dateOfBirth),
                ),
            );

        const today = getCalendarDateInTimeZone(BIRTHDAY_TIME_ZONE);
        const safeWindow = Math.min(Math.max(Math.trunc(withinDays), 0), 365);

        return rows
            .map((row) => {
                const monthDay = parseBirthdayMonthDay(row.dateOfBirth);
                if (!monthDay) return null;

                const daysUntil = resolveUpcomingBirthday(monthDay.month, monthDay.day, today);
                if (daysUntil < 0 || daysUntil > safeWindow) return null;

                return {
                    userId: row.userId,
                    name: row.name,
                    photo: row.photo ?? null,
                    teamName: row.teamName ?? null,
                    birthday: `${String(monthDay.month).padStart(2, "0")}-${String(monthDay.day).padStart(2, "0")}`,
                    daysUntil,
                    isToday: daysUntil === 0,
                } satisfies UpcomingBirthday;
            })
            .filter((birthday): birthday is UpcomingBirthday => birthday !== null)
            .sort((a, b) => a.daysUntil - b.daysUntil || a.name.localeCompare(b.name));
    }

    async getTeamMembers(teamId: number): Promise<User[]> {
        const conditions = [isNull(users.deletedAt)];

        if (teamId !== 0) {
            conditions.push(eq(users.team, teamId));
        }

        const result = await this.db
            .select({
                id: users.id,
                name: users.name,
                email: users.email,
                mobile: users.mobile,
                team: users.team,
                isActive: users.isActive,
            })
            .from(users)
            .where(and(...conditions)) as User[];

        return result;
    }

    async findUsersByRole(roleId: number) {
        return this.db
            .select({
                id: users.id,
                name: users.name,
                team: teams.name,
            })
            .from(users)
            .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
            .leftJoin(teams, eq(teams.id, sql<number>`COALESCE(${users.primaryTeamId}, ${users.team})`))
            .where(and(eq(users.roleId, roleId), isNull(users.deletedAt), eq(users.isActive, true)))
            .orderBy(asc(users.name));
    }

    async findUsersOfOps(teamId?: number) {
       // users.team = 3, user is active, not deleted
        const conditions = [
            eq(users.team, 3),
            isNull(users.deletedAt),
            eq(users.isActive, true),
        ];

        // If a specific team is provided, also filter by users.primaryTeamId
        if (teamId !== undefined) {
            conditions.push(eq(sql<number>`COALESCE(${users.primaryTeamId}, ${users.team})`, teamId));
        }

        return this.db
            .select({
                id: users.id,
                name: users.name,
                email: users.email,
                teamName: teams.name,
            })
            .from(users)
            .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
            .leftJoin(teams, eq(teams.id, sql<number>`COALESCE(${users.primaryTeamId}, ${users.team})`))
            .where(and(...conditions))
            .orderBy(asc(users.name));
    }
}
