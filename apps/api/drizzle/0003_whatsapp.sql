CREATE TYPE "public"."wa_direction" AS ENUM('IN', 'OUT');--> statement-breakpoint
CREATE TABLE "wa_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"phone" text NOT NULL,
	"contact_name" text,
	"last_message_at" timestamp with time zone,
	"analyze_after" timestamp with time zone,
	"last_analyzed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wa_conversations_phone_unique" UNIQUE("phone")
);
--> statement-breakpoint
CREATE TABLE "wa_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wamid" text NOT NULL,
	"conversation_id" uuid NOT NULL,
	"direction" "wa_direction" NOT NULL,
	"from_app" boolean DEFAULT false NOT NULL,
	"type" text NOT NULL,
	"text" text,
	"transcript" text,
	"media_id" text,
	"media_mime" text,
	"context_wamid" text,
	"sent_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wa_messages_wamid_unique" UNIQUE("wamid")
);
--> statement-breakpoint
ALTER TABLE "wa_messages" ADD CONSTRAINT "wa_messages_conversation_id_wa_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."wa_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wa_conversations_analyze_idx" ON "wa_conversations" USING btree ("analyze_after");--> statement-breakpoint
CREATE INDEX "wa_conversations_last_idx" ON "wa_conversations" USING btree ("last_message_at");--> statement-breakpoint
CREATE INDEX "wa_messages_conversation_idx" ON "wa_messages" USING btree ("conversation_id","sent_at");--> statement-breakpoint
CREATE INDEX "wa_messages_sent_idx" ON "wa_messages" USING btree ("sent_at");