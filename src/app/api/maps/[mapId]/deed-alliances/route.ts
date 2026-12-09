import { NextResponse } from "next/server";
import { getCurrentViewer } from "@/lib/auth/current-viewer";
import { hasPrismaErrorCode } from "@/lib/db/prisma-errors";
import { prisma } from "@/lib/db/prisma";
import {
  type AllianceRecord,
  findActiveMap,
  recordAllianceAudit,
  serializeAlliance
} from "@/lib/deed-alliances/database";
import { validateDeedAllianceInput } from "@/lib/domain/deed-alliances";
import { canReadMap, canWriteMarkers } from "@/lib/domain/permissions";
import { readJson } from "@/lib/http/read-json";

type RouteContext = {
  params: Promise<{
    mapId: string;
  }>;
};

export async function GET(_request: Request, context: RouteContext) {
  const viewer = await getCurrentViewer();
  const { mapId } = await context.params;

  if (viewer === null || !canReadMap(viewer, mapId)) {
    return NextResponse.json({ error: "Read access is required" }, { status: 403 });
  }

  const map = await findActiveMap(mapId);

  if (map === null) {
    return NextResponse.json({ error: "Map was not found" }, { status: 404 });
  }

  const alliances = await prisma.deedAlliance.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true },
    where: { mapId: map.id }
  });

  return NextResponse.json({ alliances });
}

export async function POST(request: Request, context: RouteContext) {
  const viewer = await getCurrentViewer();
  const { mapId } = await context.params;

  if (viewer === null || !canWriteMarkers(viewer, mapId)) {
    return NextResponse.json({ error: "Write access is required" }, { status: 403 });
  }

  const body = await readJson(request);
  const input = validateDeedAllianceInput(body);

  if (!input.ok) {
    return NextResponse.json({ error: input.error }, { status: 400 });
  }

  const map = await findActiveMap(mapId);

  if (map === null) {
    return NextResponse.json({ error: "Map was not found" }, { status: 404 });
  }

  const where = { mapId_name: { mapId: map.id, name: input.value.name } };
  const existing = await prisma.deedAlliance.findUnique({ where });

  if (existing !== null) {
    return NextResponse.json({ alliance: serializeAlliance(existing) });
  }

  let alliance: AllianceRecord;

  try {
    alliance = await prisma.deedAlliance.create({
      data: {
        mapId: map.id,
        name: input.value.name
      }
    });
  } catch (error) {
    // Another request created the same alliance concurrently.
    const concurrent = hasPrismaErrorCode(error, "P2002")
      ? await prisma.deedAlliance.findUnique({ where })
      : null;

    if (concurrent === null) {
      throw error;
    }

    return NextResponse.json({ alliance: serializeAlliance(concurrent) });
  }

  await recordAllianceAudit({
    actorUserId: viewer.id,
    allianceId: alliance.id,
    allianceName: alliance.name,
    changedField: "deedAlliance",
    mapId: map.id
  });

  return NextResponse.json({ alliance: serializeAlliance(alliance) }, { status: 201 });
}
