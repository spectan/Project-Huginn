import { beforeEach, describe, expect, it, vi } from "vitest";
import { jsonRequest } from "@/test/http";

const mocks = vi.hoisted(() => {
  const state = {
    allianceFindFirst: vi.fn(async (input: unknown) => {
      void input;

      return null as null | { id: string; mapId: string; name: string };
    }),
    allianceUpdate: vi.fn(async (input: { data: { name: string } }) => ({
      id: "alliance-1",
      name: input.data.name
    })),
    allianceDelete: vi.fn(async (input: unknown) => {
      void input;

      return {};
    }),
    auditCreate: vi.fn(async () => ({})),
    currentViewer: null as null | {
      accessLevel: "WRITE" | "READ" | "NONE";
      approvalStatus: "APPROVED" | "PENDING";
      id: string;
      isAdmin: boolean;
      mapPermissions?: readonly [{ accessLevel: "WRITE"; isOperator: false; mapId: string }];
    },
    deedUpdateMany: vi.fn(async (input: unknown) => {
      void input;

      return { count: 2 };
    }),
    map: null as null | { id: string }
  };

  return state;
});

vi.mock("@/lib/auth/current-viewer", () => ({
  getCurrentViewer: vi.fn(async () => mocks.currentViewer)
}));

vi.mock("@/lib/db/prisma", () => {
  const client = {
    auditEvent: { create: mocks.auditCreate },
    deed: { updateMany: mocks.deedUpdateMany },
    deedAlliance: {
      delete: mocks.allianceDelete,
      findFirst: mocks.allianceFindFirst,
      update: mocks.allianceUpdate
    },
    map: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; isActive: boolean } }) => (
        where.id === "map-1" && where.isActive ? mocks.map : null
      ))
    }
  };

  return {
    prisma: {
      ...client,
      $transaction: async (work: (transaction: typeof client) => Promise<unknown>) => work(client)
    }
  };
});

import { DELETE, PATCH } from "./route";

const params = { params: Promise.resolve({ allianceId: "alliance-1", mapId: "map-1" }) };
const existing = { id: "alliance-1", mapId: "map-1", name: "Old Name" };
const writer = {
  accessLevel: "WRITE",
  approvalStatus: "APPROVED",
  id: "writer-1",
  isAdmin: false,
  mapPermissions: [{ accessLevel: "WRITE", isOperator: false, mapId: "map-1" }]
} as const;
const admin = { accessLevel: "WRITE", approvalStatus: "APPROVED", id: "admin-1", isAdmin: true } as const;

function patchRequest(body: unknown): Request {
  return jsonRequest("http://localhost/api/maps/map-1/deed-alliances/alliance-1", "PATCH", body);
}

describe("deed alliance item route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.currentViewer = null;
    mocks.map = { id: "map-1" };
    mocks.allianceFindFirst.mockResolvedValue(existing);
  });

  it("renames an alliance and moves its deeds to the new name", async () => {
    mocks.currentViewer = writer;

    const response = await PATCH(patchRequest({ name: "New Name" }), params);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ alliance: { id: "alliance-1", name: "New Name" } });
    expect(mocks.deedUpdateMany).toHaveBeenCalledWith({
      data: { alliance: "New Name" },
      where: { alliance: "Old Name", mapId: "map-1" }
    });
    expect(mocks.auditCreate).toHaveBeenCalledTimes(1);
  });

  it("does not touch deeds when the name is unchanged", async () => {
    mocks.currentViewer = writer;

    const response = await PATCH(patchRequest({ name: "Old Name" }), params);

    expect(response.status).toBe(200);
    expect(mocks.deedUpdateMany).not.toHaveBeenCalled();
  });

  it("requires write access to rename", async () => {
    const response = await PATCH(patchRequest({ name: "New Name" }), params);

    expect(response.status).toBe(403);
    expect(mocks.allianceUpdate).not.toHaveBeenCalled();
  });

  it("reports an unknown alliance", async () => {
    mocks.currentViewer = writer;
    mocks.allianceFindFirst.mockResolvedValueOnce(null);

    const response = await PATCH(patchRequest({ name: "New Name" }), params);

    expect(response.status).toBe(404);
  });

  it("only lets admins delete, and un-allies the deeds", async () => {
    mocks.currentViewer = writer;

    const denied = await DELETE(new Request("http://localhost/x", { method: "DELETE" }), params);

    expect(denied.status).toBe(403);
    expect(mocks.allianceDelete).not.toHaveBeenCalled();

    mocks.currentViewer = admin;

    const response = await DELETE(new Request("http://localhost/x", { method: "DELETE" }), params);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ alliance: { id: "alliance-1" } });
    expect(mocks.deedUpdateMany).toHaveBeenCalledWith({
      data: { alliance: null },
      where: { alliance: "Old Name", mapId: "map-1" }
    });
    expect(mocks.allianceDelete).toHaveBeenCalledWith({ where: { id: "alliance-1" } });
  });
});
