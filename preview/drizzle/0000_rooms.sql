CREATE TABLE rooms (code TEXT PRIMARY KEY, owner TEXT NOT NULL, epoch TEXT NOT NULL, seen INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX rooms_seen ON rooms(seen);
--> statement-breakpoint
CREATE TABLE links (code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE, epoch TEXT NOT NULL, id TEXT NOT NULL, seen INTEGER NOT NULL, sent INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(code,epoch,id));
--> statement-breakpoint
CREATE TABLE mail (id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE, epoch TEXT NOT NULL, sender TEXT NOT NULL, dest TEXT NOT NULL, payload TEXT NOT NULL, created INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX mail_inbox ON mail(code,epoch,dest,id);
--> statement-breakpoint
CREATE INDEX mail_age ON mail(created);
