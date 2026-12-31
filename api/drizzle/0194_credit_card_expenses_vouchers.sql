CREATE TABLE "credit_card_expenses" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"credit_card_id" bigint NOT NULL,
	"expense_type" varchar(30) NOT NULL,
	"expense_date" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"project_id" bigint,
	"invoice_file" text,
	"remarks" varchar(500),
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_cc_expenses_type" CHECK ("credit_card_expenses"."expense_type" IN ('PROJECT_EXPENSE', 'VOUCHER_PURCHASE')),
	CONSTRAINT "chk_cc_expenses_amount_positive" CHECK ("credit_card_expenses"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "credit_card_voucher_usages" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"voucher_id" bigint NOT NULL,
	"usage_date" date NOT NULL,
	"amount_used" numeric(14, 2) NOT NULL,
	"project_id" bigint NOT NULL,
	"invoice_file" text NOT NULL,
	"remarks" varchar(500),
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_cc_voucher_usages_amount_positive" CHECK ("credit_card_voucher_usages"."amount_used" > 0)
);
--> statement-breakpoint
CREATE TABLE "credit_card_vouchers" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"source_expense_id" bigint NOT NULL,
	"voucher_name" varchar(150) NOT NULL,
	"purchase_amount" numeric(14, 2) NOT NULL,
	"remaining_balance" numeric(14, 2) NOT NULL,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_cc_vouchers_purchase_positive" CHECK ("credit_card_vouchers"."purchase_amount" > 0),
	CONSTRAINT "chk_cc_vouchers_remaining_bounds" CHECK ("credit_card_vouchers"."remaining_balance" >= 0 AND "credit_card_vouchers"."remaining_balance" <= "credit_card_vouchers"."purchase_amount")
);
--> statement-breakpoint
CREATE TABLE "credit_cards" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"name" varchar(120) NOT NULL,
	"last4" varchar(4) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chk_credit_cards_last4_digits" CHECK ("credit_cards"."last4" ~ '^[0-9]{4}$')
);
--> statement-breakpoint
ALTER TABLE "credit_card_expenses" ADD CONSTRAINT "credit_card_expenses_credit_card_id_credit_cards_id_fk" FOREIGN KEY ("credit_card_id") REFERENCES "public"."credit_cards"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_card_expenses" ADD CONSTRAINT "credit_card_expenses_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_card_expenses" ADD CONSTRAINT "credit_card_expenses_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_card_voucher_usages" ADD CONSTRAINT "credit_card_voucher_usages_voucher_id_credit_card_vouchers_id_fk" FOREIGN KEY ("voucher_id") REFERENCES "public"."credit_card_vouchers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_card_voucher_usages" ADD CONSTRAINT "credit_card_voucher_usages_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_card_voucher_usages" ADD CONSTRAINT "credit_card_voucher_usages_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_card_vouchers" ADD CONSTRAINT "credit_card_vouchers_source_expense_id_credit_card_expenses_id_fk" FOREIGN KEY ("source_expense_id") REFERENCES "public"."credit_card_expenses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_card_vouchers" ADD CONSTRAINT "credit_card_vouchers_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_cards" ADD CONSTRAINT "credit_cards_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_cc_expenses_card_id" ON "credit_card_expenses" USING btree ("credit_card_id");--> statement-breakpoint
CREATE INDEX "idx_cc_expenses_type" ON "credit_card_expenses" USING btree ("expense_type");--> statement-breakpoint
CREATE INDEX "idx_cc_expenses_project_id" ON "credit_card_expenses" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_cc_expenses_date" ON "credit_card_expenses" USING btree ("expense_date");--> statement-breakpoint
CREATE INDEX "idx_cc_voucher_usages_voucher_id" ON "credit_card_voucher_usages" USING btree ("voucher_id");--> statement-breakpoint
CREATE INDEX "idx_cc_voucher_usages_project_id" ON "credit_card_voucher_usages" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_cc_voucher_usages_date" ON "credit_card_voucher_usages" USING btree ("usage_date");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_cc_vouchers_source_expense_id" ON "credit_card_vouchers" USING btree ("source_expense_id");--> statement-breakpoint
CREATE INDEX "idx_cc_vouchers_remaining_balance" ON "credit_card_vouchers" USING btree ("remaining_balance");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_credit_cards_name_last4" ON "credit_cards" USING btree ("name","last4");