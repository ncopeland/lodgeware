-- Additive: Lemur Ledger, meeting-recording permission (default off), minutes drafts.
-- Existing rows keep working. Recording permission and the ledger stay off.

ALTER TABLE "Lodge" ADD COLUMN "moduleLedger" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Lodge" ADD COLUMN "minutesRecordingAllowed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Lodge" ADD COLUMN "minutesRecordingAllowedAt" DATETIME;
ALTER TABLE "Lodge" ADD COLUMN "minutesRecordingAllowedBy" TEXT;

CREATE TABLE "MinutesDraft" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "authorId" TEXT,
    "title" TEXT NOT NULL,
    "meetingDate" DATETIME NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'stated',
    "summary" TEXT NOT NULL,
    "transcript" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "publishedId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MinutesDraft_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MinutesDraft_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "MinutesDraft_lodgeId_status_idx" ON "MinutesDraft"("lodgeId", "status");

CREATE TABLE "MinutesRecording" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userEmail" TEXT NOT NULL,
    "userName" TEXT,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stoppedAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'recording',
    CONSTRAINT "MinutesRecording_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "MinutesRecording_lodgeId_status_idx" ON "MinutesRecording"("lodgeId", "status");

CREATE TABLE "LedgerAccount" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "parentId" TEXT,
    "name" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "code" TEXT NOT NULL DEFAULT '',
    "placeholder" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LedgerAccount_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "LedgerAccount_lodgeId_fullName_key" ON "LedgerAccount"("lodgeId", "fullName");
CREATE INDEX "LedgerAccount_lodgeId_parentId_idx" ON "LedgerAccount"("lodgeId", "parentId");

CREATE TABLE "LedgerTransaction" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "postedOn" DATETIME NOT NULL,
    "num" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "enteredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LedgerTransaction_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "LedgerTransaction_lodgeId_postedOn_idx" ON "LedgerTransaction"("lodgeId", "postedOn");

CREATE TABLE "LedgerSplit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "valueCents" INTEGER NOT NULL,
    "memo" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "LedgerSplit_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "LedgerTransaction" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "LedgerSplit_lodgeId_accountId_idx" ON "LedgerSplit"("lodgeId", "accountId");
CREATE INDEX "LedgerSplit_transactionId_idx" ON "LedgerSplit"("transactionId");
