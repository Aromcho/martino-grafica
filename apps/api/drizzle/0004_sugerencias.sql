CREATE TYPE "public"."wa_draft_status" AS ENUM('NEW', 'APPROVED', 'DISCARDED', 'EXPIRED');--> statement-breakpoint
CREATE TABLE "wa_order_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"status" "wa_draft_status" DEFAULT 'NEW' NOT NULL,
	"origin" text DEFAULT 'pegado' NOT NULL,
	"conversation_id" uuid,
	"confirmed" boolean DEFAULT false NOT NULL,
	"customer_name" text DEFAULT '' NOT NULL,
	"phone" text,
	"title" text DEFAULT '' NOT NULL,
	"details" text,
	"delivery" "delivery_method" DEFAULT 'PICKUP' NOT NULL,
	"due_date" date,
	"due_note" text,
	"total" integer,
	"deposit" integer,
	"excerpt" text,
	"model" text,
	"order_id" uuid,
	"created_by" uuid,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"discard_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wa_order_drafts" ADD CONSTRAINT "wa_order_drafts_conversation_id_wa_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."wa_conversations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_order_drafts" ADD CONSTRAINT "wa_order_drafts_order_id_work_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."work_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_order_drafts" ADD CONSTRAINT "wa_order_drafts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_order_drafts" ADD CONSTRAINT "wa_order_drafts_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wa_order_drafts_status_idx" ON "wa_order_drafts" USING btree ("status","created_at");