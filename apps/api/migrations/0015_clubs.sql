CREATE TABLE `club_money` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`kind` text NOT NULL,
	`account_id` text NOT NULL,
	`person_id` text,
	`event_id` text,
	`amount` integer NOT NULL,
	`date` text NOT NULL,
	`method` text NOT NULL,
	`reference` text NOT NULL,
	`description` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`account_id`) REFERENCES `accounts`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`person_id`) REFERENCES `people`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`event_id`) REFERENCES `events`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "club_money_amount" CHECK(typeof(amount) = 'integer' AND amount > 0),
	CONSTRAINT "club_money_person" CHECK((kind = 'fees') = (person_id IS NOT NULL)),
	CONSTRAINT "club_money_kind" CHECK(kind IN ('fees', 'income', 'spending'))
);
--> statement-breakpoint
CREATE INDEX `club_money_date` ON `club_money` (`org_id`,`date`,`id`,`kind`,`amount`);--> statement-breakpoint
CREATE INDEX `club_money_reference` ON `club_money` (`org_id`,`method`,lower("reference"));--> statement-breakpoint
CREATE INDEX `club_money_event` ON `club_money` (`org_id`,`event_id`);--> statement-breakpoint
CREATE TABLE `club_money_reversals` (
	`org_id` text NOT NULL,
	`money_id` text NOT NULL,
	`request_id` text NOT NULL,
	`date` text NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `money_id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`money_id`) REFERENCES `club_money`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `club_money_reversals_date` ON `club_money_reversals` (`org_id`,`date`);--> statement-breakpoint
CREATE TABLE `committee_posts` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`title` text NOT NULL,
	`person_id` text NOT NULL,
	`starts_on` text NOT NULL,
	`ends_on` text,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`person_id`) REFERENCES `people`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "committee_posts_dates" CHECK(ends_on IS NULL OR ends_on >= starts_on)
);
--> statement-breakpoint
CREATE INDEX `committee_posts_person` ON `committee_posts` (`org_id`,`person_id`);--> statement-breakpoint
CREATE TABLE `due_payments` (
	`org_id` text NOT NULL,
	`money_id` text NOT NULL,
	`due_id` text NOT NULL,
	`amount` integer NOT NULL,
	PRIMARY KEY(`org_id`, `money_id`, `due_id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`money_id`) REFERENCES `club_money`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`due_id`) REFERENCES `dues`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "due_payments_amount" CHECK(typeof(amount) = 'integer' AND amount > 0)
);
--> statement-breakpoint
CREATE INDEX `due_payments_due` ON `due_payments` (`org_id`,`due_id`);--> statement-breakpoint
CREATE TABLE `due_waivers` (
	`org_id` text NOT NULL,
	`due_id` text NOT NULL,
	`amount` integer NOT NULL,
	`request_id` text NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `due_id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`due_id`) REFERENCES `dues`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "due_waivers_amount" CHECK(typeof(amount) = 'integer' AND amount > 0)
);
--> statement-breakpoint
CREATE TABLE `dues` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`plan_id` text NOT NULL,
	`person_id` text NOT NULL,
	`period_start` text NOT NULL,
	`due_on` text NOT NULL,
	`amount` integer NOT NULL,
	`owed` integer NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`plan_id`) REFERENCES `fee_plans`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`person_id`) REFERENCES `people`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "dues_amount" CHECK(typeof(amount) = 'integer' AND amount > 0),
	CONSTRAINT "dues_owed" CHECK(owed BETWEEN 0 AND amount)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dues_once` ON `dues` (`org_id`,`plan_id`,`person_id`,`period_start`);--> statement-breakpoint
CREATE INDEX `dues_person` ON `dues` (`org_id`,`person_id`,`due_on`);--> statement-breakpoint
CREATE INDEX `dues_due` ON `dues` (`org_id`,`due_on`,`id`);--> statement-breakpoint
CREATE INDEX `dues_open` ON `dues` (`org_id`,`due_on`,`id`) WHERE owed > 0;--> statement-breakpoint
CREATE TABLE `event_people` (
	`org_id` text NOT NULL,
	`event_id` text NOT NULL,
	`person_id` text NOT NULL,
	`reply` text,
	`attended` integer,
	PRIMARY KEY(`org_id`, `event_id`, `person_id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`event_id`) REFERENCES `events`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`person_id`) REFERENCES `people`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `event_people_person` ON `event_people` (`org_id`,`person_id`);--> statement-breakpoint
CREATE TABLE `events` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`title` text NOT NULL,
	`kind` text NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`location` text DEFAULT '' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`team_id` text,
	`match_json` text,
	`our_score` integer,
	`their_score` integer,
	`result_note` text DEFAULT '' NOT NULL,
	`cancelled_at` integer,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`team_id`) REFERENCES `teams`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "events_time_order" CHECK(ends_at > starts_at),
	CONSTRAINT "events_scores" CHECK((our_score IS NULL) = (their_score IS NULL))
);
--> statement-breakpoint
CREATE INDEX `events_time` ON `events` (`org_id`,`starts_at`);--> statement-breakpoint
CREATE INDEX `events_team` ON `events` (`org_id`,`team_id`,`starts_at`);--> statement-breakpoint
CREATE TABLE `fee_plans` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`amount` integer NOT NULL,
	`period` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "fee_plans_amount" CHECK(typeof(amount) = 'integer' AND amount > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `fee_plans_name` ON `fee_plans` (`org_id`,`name`);--> statement-breakpoint
CREATE TABLE `people` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`member_no` text NOT NULL,
	`name` text NOT NULL,
	`category` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`joined_on` text NOT NULL,
	`left_on` text,
	`phone` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`born_on` text,
	`contact` text DEFAULT '' NOT NULL,
	`membership_id` text,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`membership_id`) REFERENCES `memberships`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `people_member_no` ON `people` (`org_id`,lower("member_no"));--> statement-breakpoint
CREATE UNIQUE INDEX `people_membership` ON `people` (`org_id`,`membership_id`);--> statement-breakpoint
CREATE INDEX `people_name` ON `people` (`org_id`,`name`);--> statement-breakpoint
CREATE TABLE `team_players` (
	`org_id` text NOT NULL,
	`team_id` text NOT NULL,
	`person_id` text NOT NULL,
	`position` text DEFAULT '' NOT NULL,
	`shirt_no` integer,
	`captain` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`org_id`, `team_id`, `person_id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`team_id`) REFERENCES `teams`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`person_id`) REFERENCES `people`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `team_players_person` ON `team_players` (`org_id`,`person_id`);--> statement-breakpoint
CREATE TABLE `teams` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`sport` text DEFAULT '' NOT NULL,
	`season` text DEFAULT '' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `teams_name` ON `teams` (`org_id`,`name`,`season`);--> statement-breakpoint
ALTER TABLE `organizations` ADD `kind` text DEFAULT 'investment' NOT NULL;--> statement-breakpoint
ALTER TABLE `organizations` ADD `features_json` text DEFAULT '["investing"]' NOT NULL;--> statement-breakpoint
-- New built-in roles for organizations that already exist. What they may do is defined in code. A custom role may already have the name.
INSERT INTO roles (org_id, id, name, system_key)
  SELECT o.id, r.key, CASE WHEN EXISTS (SELECT 1 FROM roles x WHERE x.org_id = o.id AND x.name = r.name) THEN r.name || ' (built-in)' ELSE r.name END, r.key
  FROM organizations o CROSS JOIN (SELECT 'treasurer' AS key, 'Treasurer' AS name UNION ALL SELECT 'secretary', 'Secretary' UNION ALL SELECT 'coach', 'Coach' UNION ALL SELECT 'club_member', 'Club member') r;--> statement-breakpoint
-- The account for membership fees, for organizations whose accounting is already set up. The next free code from 4200 is used.
WITH RECURSIVE code(org_id, n) AS (
  SELECT DISTINCT org_id, 4200 FROM accounts
  UNION ALL SELECT org_id, n + 1 FROM code WHERE EXISTS (SELECT 1 FROM accounts a WHERE a.org_id = code.org_id AND a.code = CAST(n AS TEXT))
)
INSERT INTO accounts (org_id, id, code, name, type) SELECT org_id, 'membership-fees', CAST(MAX(n) AS TEXT), 'Membership fees', 'income' FROM code GROUP BY org_id;--> statement-breakpoint
INSERT INTO account_mappings (org_id, event_key, account_id) SELECT org_id, 'membership_fees', id FROM accounts WHERE id = 'membership-fees';--> statement-breakpoint
-- INSERT OR REPLACE deletes the row it replaces without running delete triggers, so every unique key is checked here.
CREATE TRIGGER people_no_replace BEFORE INSERT ON people BEGIN
  SELECT RAISE(ABORT, 'record: people are kept') WHERE EXISTS (SELECT 1 FROM people WHERE org_id = NEW.org_id AND id = NEW.id);
  SELECT RAISE(ABORT, 'people: member number used') WHERE EXISTS (SELECT 1 FROM people WHERE org_id = NEW.org_id AND lower(member_no) = lower(NEW.member_no));
  SELECT RAISE(ABORT, 'people: account linked') WHERE EXISTS (SELECT 1 FROM people WHERE org_id = NEW.org_id AND membership_id = NEW.membership_id);
END;--> statement-breakpoint
CREATE TRIGGER people_no_delete BEFORE DELETE ON people BEGIN SELECT RAISE(ABORT, 'record: people are kept'); END;--> statement-breakpoint
-- `owed` is what is still unpaid. The triggers on payments, waivers and reversals keep it, and no other value is accepted here.
CREATE TRIGGER dues_owed_start BEFORE INSERT ON dues WHEN NEW.owed IS NOT NEW.amount BEGIN SELECT RAISE(ABORT, 'record: fees are kept'); END;--> statement-breakpoint
CREATE TRIGGER dues_no_update BEFORE UPDATE ON dues WHEN NEW.org_id IS NOT OLD.org_id OR NEW.id IS NOT OLD.id OR NEW.plan_id IS NOT OLD.plan_id OR NEW.person_id IS NOT OLD.person_id
  OR NEW.period_start IS NOT OLD.period_start OR NEW.due_on IS NOT OLD.due_on OR NEW.amount IS NOT OLD.amount OR NEW.created_by IS NOT OLD.created_by OR NEW.created_at IS NOT OLD.created_at
  OR NEW.owed IS NOT OLD.amount - COALESCE((SELECT amount FROM due_waivers WHERE org_id = OLD.org_id AND due_id = OLD.id), 0)
    - COALESCE((SELECT SUM(p.amount) FROM due_payments p WHERE p.org_id = OLD.org_id AND p.due_id = OLD.id
        AND NOT EXISTS (SELECT 1 FROM club_money_reversals r WHERE r.org_id = p.org_id AND r.money_id = p.money_id)), 0)
BEGIN SELECT RAISE(ABORT, 'record: fees are kept'); END;--> statement-breakpoint
CREATE TRIGGER dues_no_delete BEFORE DELETE ON dues BEGIN SELECT RAISE(ABORT, 'record: fees are kept'); END;--> statement-breakpoint
CREATE TRIGGER dues_no_replace BEFORE INSERT ON dues WHEN EXISTS (SELECT 1 FROM dues WHERE org_id = NEW.org_id AND id = NEW.id)
  OR EXISTS (SELECT 1 FROM dues WHERE org_id = NEW.org_id AND plan_id = NEW.plan_id AND person_id = NEW.person_id AND period_start = NEW.period_start) BEGIN SELECT RAISE(ABORT, 'record: fees are kept'); END;--> statement-breakpoint
CREATE TRIGGER due_waivers_no_update BEFORE UPDATE ON due_waivers BEGIN SELECT RAISE(ABORT, 'record: fees are kept'); END;--> statement-breakpoint
CREATE TRIGGER due_waivers_no_delete BEFORE DELETE ON due_waivers BEGIN SELECT RAISE(ABORT, 'record: fees are kept'); END;--> statement-breakpoint
CREATE TRIGGER due_waivers_once BEFORE INSERT ON due_waivers WHEN EXISTS (SELECT 1 FROM due_waivers WHERE org_id = NEW.org_id AND due_id = NEW.due_id) BEGIN SELECT RAISE(ABORT, 'record: fees are kept'); END;--> statement-breakpoint
CREATE TRIGGER due_waivers_owed AFTER INSERT ON due_waivers BEGIN
  SELECT RAISE(ABORT, 'club: fee overpaid') WHERE NEW.amount > (SELECT owed FROM dues WHERE org_id = NEW.org_id AND id = NEW.due_id);
  UPDATE dues SET owed = owed - NEW.amount WHERE org_id = NEW.org_id AND id = NEW.due_id;
END;--> statement-breakpoint
CREATE TRIGGER club_money_no_update BEFORE UPDATE ON club_money BEGIN SELECT RAISE(ABORT, 'record: club money is kept'); END;--> statement-breakpoint
CREATE TRIGGER club_money_no_delete BEFORE DELETE ON club_money BEGIN SELECT RAISE(ABORT, 'record: club money is kept'); END;--> statement-breakpoint
CREATE TRIGGER club_money_no_replace BEFORE INSERT ON club_money WHEN EXISTS (SELECT 1 FROM club_money WHERE org_id = NEW.org_id AND id = NEW.id) BEGIN SELECT RAISE(ABORT, 'record: club money is kept'); END;--> statement-breakpoint
-- The same bank reference is the same money, unless the first record was reversed.
CREATE TRIGGER club_money_reference_once BEFORE INSERT ON club_money WHEN EXISTS (
  SELECT 1 FROM club_money m WHERE m.org_id = NEW.org_id AND m.method = NEW.method AND lower(m.reference) = lower(NEW.reference)
    AND NOT EXISTS (SELECT 1 FROM club_money_reversals r WHERE r.org_id = m.org_id AND r.money_id = m.id)
) BEGIN SELECT RAISE(ABORT, 'club: reference used'); END;--> statement-breakpoint
CREATE TRIGGER club_money_reversals_no_update BEFORE UPDATE ON club_money_reversals BEGIN SELECT RAISE(ABORT, 'record: club money is kept'); END;--> statement-breakpoint
CREATE TRIGGER club_money_reversals_no_delete BEFORE DELETE ON club_money_reversals BEGIN SELECT RAISE(ABORT, 'record: club money is kept'); END;--> statement-breakpoint
CREATE TRIGGER club_money_reversals_once BEFORE INSERT ON club_money_reversals WHEN EXISTS (SELECT 1 FROM club_money_reversals WHERE org_id = NEW.org_id AND money_id = NEW.money_id) BEGIN SELECT RAISE(ABORT, 'record: club money is kept'); END;--> statement-breakpoint
CREATE TRIGGER club_money_reversals_owed AFTER INSERT ON club_money_reversals BEGIN
  UPDATE dues SET owed = owed + (SELECT amount FROM due_payments p WHERE p.org_id = NEW.org_id AND p.money_id = NEW.money_id AND p.due_id = dues.id)
    WHERE org_id = NEW.org_id AND id IN (SELECT due_id FROM due_payments WHERE org_id = NEW.org_id AND money_id = NEW.money_id);
END;--> statement-breakpoint
CREATE TRIGGER due_payments_no_update BEFORE UPDATE ON due_payments BEGIN SELECT RAISE(ABORT, 'record: fees are kept'); END;--> statement-breakpoint
CREATE TRIGGER due_payments_no_delete BEFORE DELETE ON due_payments BEGIN SELECT RAISE(ABORT, 'record: fees are kept'); END;--> statement-breakpoint
CREATE TRIGGER due_payments_no_replace BEFORE INSERT ON due_payments WHEN EXISTS (SELECT 1 FROM due_payments WHERE org_id = NEW.org_id AND money_id = NEW.money_id AND due_id = NEW.due_id) BEGIN SELECT RAISE(ABORT, 'record: fees are kept'); END;--> statement-breakpoint
CREATE TRIGGER due_payments_same_person BEFORE INSERT ON due_payments WHEN NOT EXISTS (
  SELECT 1 FROM club_money m JOIN dues d ON d.org_id = m.org_id AND d.id = NEW.due_id AND d.person_id = m.person_id WHERE m.org_id = NEW.org_id AND m.id = NEW.money_id AND m.kind = 'fees'
) BEGIN SELECT RAISE(ABORT, 'club: other person'); END;--> statement-breakpoint
CREATE TRIGGER due_payments_not_over AFTER INSERT ON due_payments BEGIN
  SELECT RAISE(ABORT, 'club: fee overpaid') WHERE NEW.amount > (SELECT owed FROM dues WHERE org_id = NEW.org_id AND id = NEW.due_id);
  SELECT RAISE(ABORT, 'club: more than received') WHERE (SELECT SUM(amount) FROM due_payments WHERE org_id = NEW.org_id AND money_id = NEW.money_id)
    > (SELECT amount FROM club_money WHERE org_id = NEW.org_id AND id = NEW.money_id);
  UPDATE dues SET owed = owed - NEW.amount WHERE org_id = NEW.org_id AND id = NEW.due_id;
END;
