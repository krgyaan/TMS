import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { eq, ne, desc, asc, and, or, ilike, sql, type SQL } from "drizzle-orm";
import { DRIZZLE } from "@db/database.module";
import type { DbInstance } from "@db";
import { clientDirectory } from "@db/schemas/shared/client-directory.schema";
import { users } from "@db/schemas/auth/users.schema";
import { ClientDirectorySyncService } from "@/modules/shared/client-directory/client-directory-sync.service";
import type { CreateClientDirectoryDto, UpdateClientDirectoryDto } from "./dto/client-directory.dto";

export type ClientDirectoryListFilters = {
    page?: number;
    limit?: number;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
    search?: string;
};

export type ClientDirectoryRow = {
    id: number;
    name: string;
    designation: string | null;
    address: { personal?: string | null; official?: string | null } | null;
    email: string | null;
    phone: string | null;
    organization: string | null;
    giftingTier: string | null;
    remarks: { text: string; by: string; byId: number; at: string }[] | null;
    createdBy: number | null;
    createdByName: string | null;
    createdAt: Date;
    updatedAt: Date;
};

@Injectable()
export class ClientDirectoryService {
    constructor(
        @Inject(DRIZZLE) private readonly db: DbInstance,
        private readonly clientDirectorySyncService: ClientDirectorySyncService
    ) {}

    async findAll(filters?: ClientDirectoryListFilters) {
        const page = filters?.page ?? 1;
        const limit = Math.min(Math.max(filters?.limit ?? 50, 1), 100);
        const offset = (page - 1) * limit;
        const sortOrder = filters?.sortOrder ?? "desc";
        const sortBy = filters?.sortBy ?? "createdAt";
        const search = filters?.search?.trim();

        const orderColumn =
            sortBy === "name"
                ? clientDirectory.name
                : sortBy === "designation"
                  ? clientDirectory.designation
                  : sortBy === "email"
                    ? clientDirectory.email
                    : sortBy === "phone"
                      ? clientDirectory.phone
                      : sortBy === "organization"
                        ? clientDirectory.organization
                        : sortBy === "giftingTier"
                          ? clientDirectory.giftingTier
                          : clientDirectory.createdAt;
        const orderFn = sortOrder === "desc" ? desc : asc;

        const conditions: (SQL | undefined)[] = [];
        if (search) {
            conditions.push(
                or(
                    ilike(clientDirectory.name, `%${search}%`),
                    ilike(clientDirectory.designation, `%${search}%`),
                    ilike(clientDirectory.email, `%${search}%`),
                    ilike(clientDirectory.phone, `%${search}%`),
                    ilike(clientDirectory.organization, `%${search}%`)
                )
            );
        }
        const whereClause = conditions.length > 0 ? and(...conditions.filter(Boolean)) : undefined;

        const [countResult, rows] = await Promise.all([
            this.db
                .select({ count: sql<number>`count(*)::int` })
                .from(clientDirectory)
                .where(whereClause)
                .then(([r]) => Number(r?.count ?? 0)),
            this.db
                .select()
                .from(clientDirectory)
                .leftJoin(users, eq(users.id, clientDirectory.createdBy))
                .where(whereClause)
                .orderBy(orderFn(orderColumn))
                .limit(limit)
                .offset(offset),
        ]);

        const data = rows.map(row => ({
            ...row.client_directory,
            createdByName: row.users?.name ?? null,
        }));

        return {
            data,
            meta: {
                total: countResult,
                page,
                limit,
                totalPages: Math.ceil(countResult / limit) || 1,
            },
        };
    }

    async findById(id: number): Promise<ClientDirectoryRow> {
        const [row] = await this.db.select().from(clientDirectory).leftJoin(users, eq(users.id, clientDirectory.createdBy)).where(eq(clientDirectory.id, id)).limit(1);

        if (!row) {
            throw new NotFoundException(`Client directory entry with ID ${id} not found`);
        }

        return {
            ...row.client_directory,
            createdByName: row.users?.name ?? null,
        };
    }

    async create(data: CreateClientDirectoryDto, user?: { id: number; name: string }) {
        if (data.phone) {
            const [existingPhone] = await this.db.select({ name: clientDirectory.name }).from(clientDirectory).where(eq(clientDirectory.phone, data.phone)).limit(1);
            if (existingPhone) {
                throw new ConflictException(`${existingPhone.name} already has this phone`);
            }
        }

        if (data.email) {
            const [existingEmail] = await this.db.select({ name: clientDirectory.name }).from(clientDirectory).where(eq(clientDirectory.email, data.email)).limit(1);
            if (existingEmail) {
                throw new ConflictException(`${existingEmail.name} already has this mail`);
            }
        }

        const stampedRemarks = this.stampRemarks(data.remarks, user);
        const [inserted] = await this.db
            .insert(clientDirectory)
            .values({
                name: data.name,
                designation: data.designation ?? null,
                address: data.address ?? null,
                email: data.email ?? null,
                phone: data.phone ?? null,
                organization: data.organization ?? null,
                giftingTier: data.giftingTier ?? null,
                remarks: stampedRemarks,
                createdBy: user?.id ?? null,
            })
            .returning({ id: clientDirectory.id });

        return this.findById(inserted.id);
    }

    async update(id: number, data: UpdateClientDirectoryDto, user?: { id: number; name: string }) {
        const [existing] = await this.db.select().from(clientDirectory).where(eq(clientDirectory.id, id)).limit(1);

        if (!existing) {
            throw new NotFoundException(`Client directory entry with ID ${id} not found`);
        }

        if (data.phone != null) {
            const [existingPhone] = await this.db
                .select({ name: clientDirectory.name })
                .from(clientDirectory)
                .where(and(eq(clientDirectory.phone, data.phone), ne(clientDirectory.id, id)))
                .limit(1);
            if (existingPhone) {
                throw new ConflictException(`${existingPhone.name} already has this phone`);
            }
        }

        if (data.email != null) {
            const [existingEmail] = await this.db
                .select({ name: clientDirectory.name })
                .from(clientDirectory)
                .where(and(eq(clientDirectory.email, data.email), ne(clientDirectory.id, id)))
                .limit(1);
            if (existingEmail) {
                throw new ConflictException(`${existingEmail.name} already has this mail`);
            }
        }

        const updateValues: Record<string, unknown> = { updatedAt: new Date() };

        if (data.name !== undefined) updateValues.name = data.name;
        if (data.designation !== undefined) updateValues.designation = data.designation;
        if (data.address !== undefined) updateValues.address = data.address;
        if (data.email !== undefined) updateValues.email = data.email;
        if (data.phone !== undefined) updateValues.phone = data.phone;
        if (data.organization !== undefined) updateValues.organization = data.organization;
        if (data.giftingTier !== undefined) updateValues.giftingTier = data.giftingTier;
        if (data.remarks !== undefined) {
            const current = Array.isArray(existing.remarks) ? existing.remarks : [];
            updateValues.remarks = [...current, ...this.stampRemarks(data.remarks, user)];
        }

        await this.db.update(clientDirectory).set(updateValues).where(eq(clientDirectory.id, id));

        return this.findById(id);
    }

    private stampRemarks(texts: string[] | null | undefined, user?: { id: number; name: string }) {
        if (!texts || texts.length === 0) return [];
        return texts.map(text => ({
            text,
            by: user?.name ?? "System",
            byId: user?.id ?? 0,
            at: new Date().toISOString(),
        }));
    }

    async syncAll(): Promise<{ synced: number }> {
        const allContacts: { name: string; email: string | null; phone: string | null; org: string | null }[] = [];

        const sources: {
            name: SQL<string>;
            email: SQL<string | null>;
            phone: SQL<string | null>;
            org: SQL<string | null>;
            table: SQL;
            filter?: SQL;
        }[] = [
            {
                name: sql<string>`client_name`,
                email: sql<string | null>`client_email`,
                phone: sql<string | null>`client_mobile`,
                org: sql<string | null>`NULL`,
                table: sql`tender_clients`,
            },
            { name: sql<string>`name`, email: sql<string | null>`email`, phone: sql<string | null>`phone`, org: sql<string | null>`NULL`, table: sql`physical_docs_persons` },
            { name: sql<string>`name`, email: sql<string | null>`email`, phone: sql<string | null>`phone`, org: sql<string | null>`organization`, table: sql`follow_up_persons` },
            { name: sql<string>`name`, email: sql<string | null>`email`, phone: sql<string | null>`phones->>0`, org: sql<string | null>`organization`, table: sql`wo_contacts` },
            { name: sql<string>`name`, email: sql<string | null>`email`, phone: sql<string | null>`mobile`, org: sql<string | null>`NULL`, table: sql`vendors` },
            // vendor_contact_person_* is the vendor's person. contact_person_* on
            // these two tables is our own employee and does not belong in a
            // directory of external parties.
            {
                name: sql<string>`vendor_contact_person_name`,
                email: sql<string | null>`vendor_contact_person_email`,
                phone: sql<string | null>`vendor_contact_person_phone`,
                org: sql<string | null>`seller_name`,
                table: sql`purchase_orders`,
            },
            {
                name: sql<string>`vendor_contact_person_name`,
                email: sql<string | null>`vendor_contact_person_email`,
                phone: sql<string | null>`vendor_contact_person_phone`,
                org: sql<string | null>`seller_name`,
                table: sql`vendor_work_orders`,
            },
            {
                name: sql<string>`person_name`,
                email: sql<string | null>`email`,
                phone: sql<string | null>`phone`,
                org: sql<string | null>`org_name`,
                table: sql`loan_bank_contacts`,
            },
            // project_parties only holds ship-to rows now; sellers live in vendor master.
            {
                name: sql<string>`name`,
                email: sql<string | null>`email`,
                phone: sql<string | null>`NULL`,
                org: sql<string | null>`NULL`,
                table: sql`project_parties`,
                filter: sql`type = 'ship_to'`,
            },
        ];

        for (const src of sources) {
            const rows = await this.db
                .select({ name: src.name, email: src.email, phone: src.phone, org: src.org })
                .from(src.table)
                .where(and(sql`${src.name} IS NOT NULL AND ${src.name} != ''`, src.filter ?? sql`TRUE`));

            for (const row of rows) {
                if (row.name) {
                    allContacts.push({ name: row.name, email: row.email, phone: row.phone, org: row.org });
                }
            }
        }

        // JSONB sources
        const [fuRows, sqRows, reRows] = await Promise.all([
            this.db.execute(sql`SELECT contacts FROM follow_ups WHERE contacts IS NOT NULL`),
            this.db.execute(sql`SELECT client_contacts FROM submit_queries WHERE client_contacts IS NOT NULL`),
            this.db.execute(sql`SELECT clients FROM request_extensions WHERE clients IS NOT NULL`),
        ]);

        for (const row of (fuRows as any).rows ?? []) {
            for (const c of row.contacts ?? []) {
                if (c?.name) allContacts.push({ name: c.name, email: c.email ?? null, phone: c.phone ?? null, org: c.org ?? null });
            }
        }
        for (const row of (sqRows as any).rows ?? []) {
            for (const c of row.client_contacts ?? []) {
                if (c?.client_name) allContacts.push({ name: c.client_name, email: c.client_email ?? null, phone: c.client_phone ?? null, org: c.client_org ?? null });
            }
        }
        for (const row of (reRows as any).rows ?? []) {
            for (const c of row.clients ?? []) {
                if (c?.name) allContacts.push({ name: c.name, email: c.email ?? null, phone: c.phone ?? null, org: c.org ?? null });
            }
        }

        await this.clientDirectorySyncService.syncToClientDirectory(allContacts);
        return { synced: allContacts.length };
    }

    async delete(id: number): Promise<void> {
        const [row] = await this.db.delete(clientDirectory).where(eq(clientDirectory.id, id)).returning();

        if (!row) {
            throw new NotFoundException(`Client directory entry with ID ${id} not found`);
        }
    }
}
