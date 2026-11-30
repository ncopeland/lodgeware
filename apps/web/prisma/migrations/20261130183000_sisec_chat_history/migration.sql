-- Additive: per-officer SISec chat threads.
-- Does not alter sessions, users, or SisecPendingChange. Existing rows keep working.

CREATE TABLE "SisecThread" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SisecThread_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "SisecThread_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "SisecThread_lodgeId_userId_updatedAt_idx" ON "SisecThread"("lodgeId", "userId", "updatedAt");

CREATE TABLE "SisecMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "threadId" TEXT NOT NULL,
    "lodgeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "attachmentsJson" TEXT NOT NULL DEFAULT '[]',
    "proposalIdsJson" TEXT NOT NULL DEFAULT '[]',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SisecMessage_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "SisecThread" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "SisecMessage_threadId_createdAt_idx" ON "SisecMessage"("threadId", "createdAt");
CREATE INDEX "SisecMessage_lodgeId_userId_idx" ON "SisecMessage"("lodgeId", "userId");
