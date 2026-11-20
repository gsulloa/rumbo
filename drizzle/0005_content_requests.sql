CREATE TYPE "public"."content_request_kind" AS ENUM('guide', 'stops', 'audio');--> statement-breakpoint
CREATE TYPE "public"."content_request_status" AS ENUM('pending', 'in_progress', 'done', 'failed');--> statement-breakpoint
CREATE TABLE "content_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" "content_request_kind" NOT NULL,
	"place_id" uuid NOT NULL,
	"guide_id" uuid,
	"note" text,
	"status" "content_request_status" DEFAULT 'pending' NOT NULL,
	"error" text,
	"claimed_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_requests_audio_guide" CHECK (("content_requests"."kind" = 'audio') = ("content_requests"."guide_id" is not null)),
	CONSTRAINT "content_requests_note_length" CHECK (char_length("content_requests"."note") <= 500),
	CONSTRAINT "content_requests_error_length" CHECK (char_length("content_requests"."error") <= 2000)
);
--> statement-breakpoint
ALTER TABLE "content_requests" ADD CONSTRAINT "content_requests_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "neon_auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_requests" ADD CONSTRAINT "content_requests_place_id_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."places"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_requests" ADD CONSTRAINT "content_requests_guide_id_guides_id_fk" FOREIGN KEY ("guide_id") REFERENCES "public"."guides"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "content_requests_open_place_unique" ON "content_requests" USING btree ("user_id","place_id","kind") WHERE "content_requests"."kind" <> 'audio' and "content_requests"."status" in ('pending', 'in_progress');--> statement-breakpoint
CREATE UNIQUE INDEX "content_requests_open_audio_unique" ON "content_requests" USING btree ("guide_id") WHERE "content_requests"."kind" = 'audio' and "content_requests"."status" in ('pending', 'in_progress');--> statement-breakpoint
CREATE INDEX "content_requests_user_created_idx" ON "content_requests" USING btree ("user_id","created_at");