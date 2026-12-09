import { beforeEach, describe, expect, it, vi } from "vitest";
import { jsonRequest } from "@/test/http";

const mocks = vi.hoisted(() => ({
  allianceCreate: vi.fn(async (input: unknown) => {
    void input;

    return { id: "alliance-1", name: "Northern League" };
  }),
  allianceFindMany: vi.fn(async () => [{ id: "alliance-1", name: "Northern League" }]),
  allianceFindUnique: vi.fn(async (input: unknown) => {
    void input;

    return null as null | { id: string; name: string };
  }),
  auditCreate: vi.fn(async () => ({})),
  currentViewer: null as null | {
    accessLevel: "WRITE" | "READ" | "NONE";
    approvalStatus: "APPROVED" | "PENDING";
    id: string;
    isAdmin: boolean;
    mapPermissions?: readonly [{ accessLevel: "WRITE" | "READ"; isOperator: false; mapId: string }];
  },
  map: null as null | { id: string }
}));

vi.mock("@/lib/auth/current-viewer", () => ({
  getCurrentViewer: vi.fn(async () => mocks.currentViewer)
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    auditEvent: {
      create: mocks.auditCreate
    },
    deedAlliance: {
      create: mocks.allianceCreate,
      findMany: mocks.allianceFindMany,
      findUnique: mocks.allianceFindUnique
    },
    map: {
      findFirst: vi.fn(async ({ where }: { where: { id: string; isActive: boolean } }) => (
        where.id === "map-1" && where.isActive ? mocks.map : null
      ))
    }
  }
}));

import { GET, POST } from "./route";

const params = { params: Promise.resolve({ mapId: "map-1" }) };
const writer = {
  accessLevel: "WRITE",
  approvalStatus: "APPROVED",
  id: "writer-1",
  isAdmin: false,
  mapPermissions: [{ accessLevel: "WRITE", isOperator: false, mapId: "map-1" }]
} as const;

function createRequest(body: unknown): Request {
  return jsonRequest("http://localhost/api/maps/map-1/deed-alliances", "POST", body);
}

describe("deed alliance collection route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.currentViewer = null;
    mocks.map = { id: "map-1" };
  });

  it("requires read access to list alliances", async () => {
    const response = await GET(new Request("http://localhost/api/maps/map-1/deed-alliances"), params);

    expect(response.status).toBe(403);
  });

  it("lists the map's alliances for a reader", async () => {
    mocks.currentViewer = {
      ...writer,
      accessLevel: "READ",
      mapPermissions: [{ accessLevel: "READ", isOperator: false, mapId: "map-1" }]
    };

    const response = await GET(new Request("http://localhost/api/maps/map-1/deed-alliances"), params);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      alliances: [{ id: "alliance-1", name: "Northern League" }]
    });
  });

  it("requires approved write access to create an alliance", async () => {
    mocks.currentViewer = { ...writer, approvalStatus: "PENDING" };

    const response = await POST(createRequest({ name: "Northern League" }), params);

    expect(response.status).toBe(403);
    expect(mocks.allianceCreate).not.toHaveBeenCalled();
  });

  it("rejects a blank alliance name", async () => {
    mocks.currentViewer = writer;

    const response = await POST(createRequest({ name: "   " }), params);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "Alliance name is required" });
  });

  it("lets writers create an alliance by name and audits it", async () => {
    mocks.currentViewer = writer;

    const response = await POST(createRequest({ name: " Northern League " }), params);

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ alliance: { id: "alliance-1", name: "Northern League" } });
    expect(mocks.allianceCreate).toHaveBeenCalledWith({
      data: { mapId: "map-1", name: "Northern League" }
    });
    expect(mocks.auditCreate).toHaveBeenCalledTimes(1);
  });

  it("returns the existing alliance without a second audit", async () => {
    mocks.currentViewer = writer;
    mocks.allianceFindUnique.mockResolvedValueOnce({ id: "alliance-existing", name: "Northern League" });

    const response = await POST(createRequest({ name: "Northern League" }), params);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      alliance: { id: "alliance-existing", name: "Northern League" }
    });
    expect(mocks.allianceCreate).not.toHaveBeenCalled();
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });
});
