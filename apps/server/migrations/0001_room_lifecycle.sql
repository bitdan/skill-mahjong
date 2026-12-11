-- 房间生命周期：记录最后活动时间，关闭后保留全部数据；离开或被请离的玩家移到离座记录表
ALTER TABLE "rooms" ADD COLUMN "last_active_at" timestamptz NOT NULL DEFAULT now();
--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "closed_at" timestamptz;
--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "closed_reason" text;
--> statement-breakpoint
CREATE INDEX "rooms_open_by_activity" ON "rooms" ("last_active_at") WHERE "closed_at" IS NULL;
--> statement-breakpoint
CREATE TABLE "room_departures" (
  "id" bigserial PRIMARY KEY,
  "room_code" text NOT NULL REFERENCES "rooms" ("code"),
  "seat" smallint NOT NULL CHECK ("seat" BETWEEN 0 AND 3),
  "nickname" text NOT NULL,
  "token_digest" text NOT NULL,
  "reason" text NOT NULL,
  "left_at" timestamptz NOT NULL DEFAULT now()
);
