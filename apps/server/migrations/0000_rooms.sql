CREATE TABLE "rooms" (
  "code" text PRIMARY KEY,
  "host_seat" smallint NOT NULL CHECK ("host_seat" BETWEEN 0 AND 3),
  "settings" jsonb NOT NULL,
  "revision" integer NOT NULL DEFAULT 0 CHECK ("revision" >= 0),
  "current_game_id" uuid,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "room_players" (
  "room_code" text NOT NULL REFERENCES "rooms" ("code"),
  "seat" smallint NOT NULL CHECK ("seat" BETWEEN 0 AND 3),
  "nickname" text NOT NULL CHECK (length("nickname") BETWEEN 1 AND 20),
  "token_digest" text NOT NULL CHECK (length("token_digest") = 64),
  PRIMARY KEY ("room_code", "seat"),
  UNIQUE ("room_code", "token_digest")
);
--> statement-breakpoint
CREATE TABLE "games" (
  "id" uuid PRIMARY KEY,
  "room_code" text NOT NULL REFERENCES "rooms" ("code"),
  "status" text NOT NULL CHECK ("status" IN ('playing', 'countering', 'confirming', 'finished')),
  "revision" integer NOT NULL CHECK ("revision" >= 0),
  "state" jsonb NOT NULL,
  "settings" jsonb NOT NULL,
  "catalog_version" text NOT NULL,
  "rules_version" integer NOT NULL,
  "pending_deadline" bigint,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("room_code", "id"),
  CHECK (("status" = 'countering') = ("pending_deadline" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_current_game" FOREIGN KEY ("code", "current_game_id")
  REFERENCES "games" ("room_code", "id");
--> statement-breakpoint
CREATE INDEX "games_pending_deadline" ON "games" ("pending_deadline") WHERE "pending_deadline" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE "game_events" (
  "room_code" text NOT NULL REFERENCES "rooms" ("code"),
  "actor" smallint NOT NULL CHECK ("actor" BETWEEN -1 AND 3),
  "action_id" text NOT NULL,
  "game_id" uuid,
  "revision" integer NOT NULL,
  "kind" text NOT NULL,
  "command_digest" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("room_code", "actor", "action_id"),
  UNIQUE ("room_code", "revision"),
  FOREIGN KEY ("room_code", "game_id") REFERENCES "games" ("room_code", "id")
);
