/**
 * Grand View client stub.
 * Real HTTP/API calls land here once Grand View issues partner credentials.
 * Until then, enabled=false and all methods no-op / throw "not configured".
 */

import type { GrandViewConfig } from "@/lib/source-of-truth";

export type GvLodgeSettings = {
  name: string;
  number: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  mailingStreet?: string;
  mailingCity?: string;
  mailingState?: string;
  mailingZip?: string;
  phone?: string;
  email?: string;
  statedMeeting?: string;
  meetingTime?: string;
  charteredAt?: string;
  externalId: string;
};

export type GvOfficer = {
  office: string; // WM SW JW T S SD JD
  title: string;
  holderName: string;
  holderEmail?: string;
  termStart?: string;
  externalMemberId: string;
};

export type GvMember = {
  externalMemberId: string;
  name: string;
  email?: string;
  phone?: string;
  status?: string; // Candidate | EA | FC | MM | ...
};

/** GV "Tasks Created by Lodge" row. */
export type GvTask = {
  externalId: string;
  title: string;
  body?: string;
  status: "open" | "in_progress" | "done" | "cancelled" | string;
  category?: string;
  dueAt?: string;
  assigneeExternalMemberId?: string;
  assigneeRole?: string;
  createdBy?: string;
};

/** Outbound web petition → GV prospect / membership event. */
export type GvPetitionPayload = {
  eventType: string;
  firstName: string;
  middleName?: string;
  lastName: string;
  email?: string;
  homePhone?: string;
  cellPhone?: string;
  dob?: string;
  placeOfBirth?: string;
  address?: string;
  city?: string;
  state?: string;
  zip?: string;
  occupation?: string;
  employer?: string;
  answers: Record<string, string>;
  submittedAt: string;
  lodgewareSubmissionId: string;
};

export type GvPetitionResult = {
  externalId: string;
  status?: string;
};

export class GrandViewClient {
  constructor(private readonly cfg: GrandViewConfig) {}

  configured() {
    return Boolean(
      this.cfg.enabled && this.cfg.host && this.cfg.ouId && process.env.GRANDVIEW_API_KEY
    );
  }

  async pullLodgeSettings(): Promise<GvLodgeSettings> {
    this.requireReady();
    throw new Error("Grand View API not implemented — awaiting partner credentials");
  }

  async pullOfficers(): Promise<GvOfficer[]> {
    this.requireReady();
    throw new Error("Grand View API not implemented — awaiting partner credentials");
  }

  async pullRoster(): Promise<GvMember[]> {
    this.requireReady();
    throw new Error("Grand View API not implemented — awaiting partner credentials");
  }

  /** Pull lodge-created tasks from Grand View. */
  async pullTasks(): Promise<GvTask[]> {
    this.requireReady();
    throw new Error("Grand View API not implemented — awaiting partner credentials");
  }

  /** Push a locally created task into GV (when lodge creates in LodgeWare first). */
  async pushTask(_task: Omit<GvTask, "externalId"> & { externalId?: string }): Promise<GvTask> {
    this.requireReady();
    throw new Error("Grand View API not implemented — awaiting partner credentials");
  }

  /**
   * Push a web petition / prospect into GV (Petitioned / Web Inquiry / New Prospect).
   * Pipeline remains LodgeWare SoT; this is outbound notify when `petitions` is in scopes.
   */
  async pushPetition(payload: GvPetitionPayload): Promise<GvPetitionResult> {
    this.requireReady();
    // Wire real HTTP once Grand View issues partner credentials / petition endpoint.
    // Expected shape mirrors lodge secretary creating a pending candidate + Petitioned event.
    void payload;
    throw new Error("Grand View petition API not implemented — awaiting partner credentials");
  }

  private requireReady() {
    if (!this.cfg.enabled) {
      throw new Error("Grand View integration disabled for this tenant");
    }
    if (!this.configured()) {
      throw new Error(
        "Grand View enabled but missing host/ouId/GRANDVIEW_API_KEY — use local population"
      );
    }
  }
}

export function createGrandViewClient(cfg: GrandViewConfig) {
  return new GrandViewClient(cfg);
}
