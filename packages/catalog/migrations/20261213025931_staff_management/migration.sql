ALTER TABLE `user` ADD `must_change_password` integer DEFAULT false NOT NULL;
--> statement-breakpoint
-- Hand-written (keep when regenerating): Staff seeded before #26 got the admin
-- plugin's default "user" role; Kairo now has the single role "staff".
UPDATE `user` SET `role` = 'staff' WHERE `role` IS NULL OR `role` = 'user';
