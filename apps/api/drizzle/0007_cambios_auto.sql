CREATE TABLE "wa_auto_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"conversation_id" uuid,
	"kind" text NOT NULL,
	"from_value" text,
	"to_value" text,
	"quote" text,
	"seen_until" timestamp with time zone,
	"undone_at" timestamp with time zone,
	"undone_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wa_auto_changes" ADD CONSTRAINT "wa_auto_changes_order_id_work_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."work_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_auto_changes" ADD CONSTRAINT "wa_auto_changes_conversation_id_wa_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."wa_conversations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_auto_changes" ADD CONSTRAINT "wa_auto_changes_undone_by_users_id_fk" FOREIGN KEY ("undone_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wa_auto_changes_created_idx" ON "wa_auto_changes" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "wa_auto_changes_conversation_idx" ON "wa_auto_changes" USING btree ("conversation_id","seen_until");