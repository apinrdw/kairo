CREATE TABLE `staff_audit_event` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_user_id` text,
	`action` text NOT NULL,
	`subject_user_id` text,
	`subject_email` text,
	`details` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `staffAuditEvent_createdAt_idx` ON `staff_audit_event` (`created_at`);