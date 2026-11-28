-- CreateTable
CREATE TABLE "Lodge" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "jurisdiction" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'America/Chicago',
    "primaryColor" TEXT NOT NULL DEFAULT '#1a2744',
    "accentColor" TEXT NOT NULL DEFAULT '#b8973a',
    "bgColor" TEXT NOT NULL DEFAULT '#f4f1e8',
    "inkColor" TEXT NOT NULL DEFAULT '#1c1917',
    "statedMeeting" TEXT,
    "meetingTime" TEXT,
    "meetingNotes" TEXT,
    "street" TEXT,
    "venueNote" TEXT,
    "zip" TEXT,
    "mailingStreet" TEXT,
    "mailingCity" TEXT,
    "mailingState" TEXT,
    "mailingZip" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "moduleTrestleboard" BOOLEAN NOT NULL DEFAULT true,
    "moduleCalendar" BOOLEAN NOT NULL DEFAULT true,
    "moduleMinutes" BOOLEAN NOT NULL DEFAULT true,
    "moduleOfficers" BOOLEAN NOT NULL DEFAULT true,
    "moduleRoster" BOOLEAN NOT NULL DEFAULT true,
    "moduleDues" BOOLEAN NOT NULL DEFAULT true,
    "modulePipeline" BOOLEAN NOT NULL DEFAULT true,
    "moduleTasks" BOOLEAN NOT NULL DEFAULT true,
    "moduleChat" BOOLEAN NOT NULL DEFAULT true,
    "moduleStripe" BOOLEAN NOT NULL DEFAULT false,
    "moduleAiAssistant" BOOLEAN NOT NULL DEFAULT false,
    "grandviewEnabled" BOOLEAN NOT NULL DEFAULT false,
    "grandviewHost" TEXT,
    "grandviewOuId" TEXT,
    "grandviewExternalId" TEXT,
    "lastSyncedAt" DATETIME,
    "annualDuesCents" INTEGER NOT NULL DEFAULT 0,
    "glPerCapitaCents" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "authentikSub" TEXT,
    "passwordHash" TEXT,
    "role" TEXT NOT NULL DEFAULT 'member',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "User_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PasswordResetToken" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "usedAt" DATETIME,
    "requestedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PasswordResetToken_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Announcement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "authorId" TEXT,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Announcement_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Announcement_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Event" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "authorId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'stated',
    "startsAt" DATETIME NOT NULL,
    "endsAt" DATETIME,
    "location" TEXT,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "dateTbd" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL DEFAULT 'local',
    "externalId" TEXT,
    "lastSyncedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Event_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Event_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MinutesDoc" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "authorId" TEXT,
    "title" TEXT NOT NULL,
    "meetingDate" DATETIME NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'stated',
    "summary" TEXT,
    "fileName" TEXT,
    "filePath" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "MinutesDoc_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MinutesDoc_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LodgeDocument" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "authorId" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'bylaws',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "fileName" TEXT NOT NULL,
    "storedName" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "effectiveAt" DATETIME,
    "current" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LodgeDocument_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LodgeDocument_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "OfficerSeat" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "office" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "holderName" TEXT,
    "holderEmail" TEXT,
    "termStart" DATETIME,
    "termEnd" DATETIME,
    "handoffNotes" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'local',
    "externalId" TEXT,
    "lastSyncedAt" DATETIME,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "OfficerSeat_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RosterMember" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "notes" TEXT,
    "status" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "source" TEXT NOT NULL DEFAULT 'local',
    "externalId" TEXT,
    "lastSyncedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "RosterMember_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SyncRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "message" TEXT,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" DATETIME,
    CONSTRAINT "SyncRun_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DuesYear" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "glPerCapitaCents" INTEGER NOT NULL DEFAULT 0,
    "dueDate" DATETIME,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DuesYear_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DuesCharge" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "duesYearId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "DuesCharge_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DuesCharge_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "RosterMember" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DuesCharge_duesYearId_fkey" FOREIGN KEY ("duesYearId") REFERENCES "DuesYear" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "DuesPayment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "chargeId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "paidAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "method" TEXT NOT NULL DEFAULT 'cash',
    "provider" TEXT,
    "providerRef" TEXT,
    "reference" TEXT,
    "notes" TEXT,
    "recordedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DuesPayment_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "DuesPayment_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "DuesCharge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "GlRemittance" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "year" INTEGER,
    "amountCents" INTEGER NOT NULL,
    "paidAt" DATETIME,
    "reference" TEXT,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GlRemittance_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LodgeTask" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "category" TEXT,
    "dueAt" DATETIME,
    "assigneeRole" TEXT,
    "assigneeId" TEXT,
    "createdBy" TEXT,
    "source" TEXT NOT NULL DEFAULT 'local',
    "externalId" TEXT,
    "lastSyncedAt" DATETIME,
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LodgeTask_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LodgeTask_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "RosterMember" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ChatChannel" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "visibility" TEXT NOT NULL DEFAULT 'all',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChatChannel_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ChatMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "authorId" TEXT,
    "authorLabel" TEXT NOT NULL,
    "memberId" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChatMessage_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChatMessage_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "ChatChannel" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChatMessage_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "RosterMember" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ChatChannelRead" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "userEmail" TEXT NOT NULL,
    "lastReadAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ChatChannelRead_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ChatChannelRead_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "ChatChannel" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PipelinePerson" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "stage" TEXT NOT NULL DEFAULT 'inquiry',
    "petitionAt" DATETIME,
    "eaAt" DATETIME,
    "fcAt" DATETIME,
    "mmAt" DATETIME,
    "mentorName" TEXT,
    "notes" TEXT,
    "source" TEXT NOT NULL DEFAULT 'local',
    "externalId" TEXT,
    "rosterMemberId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PipelinePerson_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PipelinePerson_rosterMemberId_fkey" FOREIGN KEY ("rosterMemberId") REFERENCES "RosterMember" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "PetitionSubmission" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "answersJson" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "pipelinePersonId" TEXT,
    "gvSyncStatus" TEXT NOT NULL DEFAULT 'pending',
    "gvExternalId" TEXT,
    "gvSyncError" TEXT,
    "gvSyncedAt" DATETIME,
    "feeCents" INTEGER NOT NULL DEFAULT 0,
    "feeStatus" TEXT NOT NULL DEFAULT 'none',
    "feeProvider" TEXT,
    "feeProviderRef" TEXT,
    "feePaidAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PetitionSubmission_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PetitionSubmission_pipelinePersonId_fkey" FOREIGN KEY ("pipelinePersonId") REFERENCES "PipelinePerson" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ContentPage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ContentPage_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "GalleryItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "caption" TEXT,
    "imagePath" TEXT NOT NULL,
    "attribution" TEXT,
    "historic" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GalleryItem_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ContentChangeLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "lodgeId" TEXT NOT NULL,
    "userId" TEXT,
    "userEmail" TEXT,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "beforeJson" TEXT,
    "afterJson" TEXT,
    "source" TEXT NOT NULL DEFAULT 'editor',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContentChangeLog_lodgeId_fkey" FOREIGN KEY ("lodgeId") REFERENCES "Lodge" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Lodge_slug_key" ON "Lodge"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "User_lodgeId_email_key" ON "User"("lodgeId", "email");

-- CreateIndex
CREATE INDEX "PasswordResetToken_tokenHash_idx" ON "PasswordResetToken"("tokenHash");

-- CreateIndex
CREATE INDEX "PasswordResetToken_lodgeId_email_idx" ON "PasswordResetToken"("lodgeId", "email");

-- CreateIndex
CREATE INDEX "Event_lodgeId_startsAt_idx" ON "Event"("lodgeId", "startsAt");

-- CreateIndex
CREATE INDEX "Event_lodgeId_isPublic_startsAt_idx" ON "Event"("lodgeId", "isPublic", "startsAt");

-- CreateIndex
CREATE INDEX "LodgeDocument_lodgeId_kind_current_idx" ON "LodgeDocument"("lodgeId", "kind", "current");

-- CreateIndex
CREATE UNIQUE INDEX "OfficerSeat_lodgeId_office_key" ON "OfficerSeat"("lodgeId", "office");

-- CreateIndex
CREATE INDEX "RosterMember_lodgeId_externalId_idx" ON "RosterMember"("lodgeId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "DuesYear_lodgeId_year_key" ON "DuesYear"("lodgeId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "DuesCharge_memberId_duesYearId_key" ON "DuesCharge"("memberId", "duesYearId");

-- CreateIndex
CREATE UNIQUE INDEX "DuesPayment_lodgeId_provider_providerRef_key" ON "DuesPayment"("lodgeId", "provider", "providerRef");

-- CreateIndex
CREATE INDEX "LodgeTask_lodgeId_status_idx" ON "LodgeTask"("lodgeId", "status");

-- CreateIndex
CREATE INDEX "LodgeTask_lodgeId_externalId_idx" ON "LodgeTask"("lodgeId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "ChatChannel_lodgeId_slug_key" ON "ChatChannel"("lodgeId", "slug");

-- CreateIndex
CREATE INDEX "ChatMessage_channelId_createdAt_idx" ON "ChatMessage"("channelId", "createdAt");

-- CreateIndex
CREATE INDEX "ChatChannelRead_lodgeId_userEmail_idx" ON "ChatChannelRead"("lodgeId", "userEmail");

-- CreateIndex
CREATE UNIQUE INDEX "ChatChannelRead_channelId_userEmail_key" ON "ChatChannelRead"("channelId", "userEmail");

-- CreateIndex
CREATE UNIQUE INDEX "PipelinePerson_rosterMemberId_key" ON "PipelinePerson"("rosterMemberId");

-- CreateIndex
CREATE INDEX "PipelinePerson_lodgeId_externalId_idx" ON "PipelinePerson"("lodgeId", "externalId");

-- CreateIndex
CREATE INDEX "PetitionSubmission_lodgeId_createdAt_idx" ON "PetitionSubmission"("lodgeId", "createdAt");

-- CreateIndex
CREATE INDEX "PetitionSubmission_gvSyncStatus_idx" ON "PetitionSubmission"("gvSyncStatus");

-- CreateIndex
CREATE UNIQUE INDEX "PetitionSubmission_lodgeId_feeProviderRef_key" ON "PetitionSubmission"("lodgeId", "feeProviderRef");

-- CreateIndex
CREATE UNIQUE INDEX "ContentPage_lodgeId_slug_key" ON "ContentPage"("lodgeId", "slug");

-- CreateIndex
CREATE INDEX "ContentChangeLog_lodgeId_createdAt_idx" ON "ContentChangeLog"("lodgeId", "createdAt");

