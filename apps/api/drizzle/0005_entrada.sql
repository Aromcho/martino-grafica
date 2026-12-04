ALTER TABLE "wa_order_drafts" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "wa_order_drafts" ADD CONSTRAINT "wa_order_drafts_external_id_unique" UNIQUE("external_id");