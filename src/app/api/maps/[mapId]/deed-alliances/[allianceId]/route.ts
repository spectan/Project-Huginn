import { NextResponse } from "next/server";
import { getCurrentViewer } from "@/lib/auth/current-viewer";
import { hasPrismaErrorCode } from "@/lib/db/prisma-errors";
import { prisma } from "@/lib/db/prisma";
import { findActiveMap, recordAllianceAudit, serializeAlliance } from "@/lib/deed-alliances/database";
import { validateDeedAllianceInput } from "@/lib/domain/deed-alliances";
import { canDeleteNoteCategories, canWriteMarkers } from "@/lib/domain/permissions";
import { readJson } from "@/lib/http/read-json";

type RouteContext = {
  params: Promise<{
    allianceId: string;
    mapId: string;
  }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  const viewer = await getCurrentViewer();
  const { allianceId, mapId } = await context.params;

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

  const existing = await prisma.deedAlliance.findFirst({
    select: { id: true, mapId: true, name: true },
    where: {
      id: allianceId,
      mapId: map.id
    }
  });

  if (existing === null) {
    return NextResponse.json({ error: "Alliance was not found" }, { status: 404 });
  }

  try {
    const alliance = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.deedAlliance.update({
        data: {
          name: input.value.name
        },
        where: { id: existing.id }
      });

      if (existing.name !== updated.name) {
        await transaction.deed.updateMany({
          data: { alliance: updated.name },
          where: {
            alliance: existing.name,
            mapId: map.id
          }
        });
      }

      return updated;
    });

    await recordAllianceAudit({
      actorUserId: viewer.id,
      allianceId: alliance.id,
      allianceName: alliance.name,
      changedField: "deedAlliance",
      mapId: map.id
    });

    return NextResponse.json({
      alliance: serializeAlliance(alliance)
    });
  } catch (error) {
    if (hasPrismaErrorCode(error, "P2002")) {
      return NextResponse.json({ error: "Alliance name already exists" }, { status: 409 });
    }

    throw error;
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const viewer = await getCurrentViewer();

  if (viewer === null || !canDeleteNoteCategories(viewer)) {
    return NextResponse.json({ error: "Admin access is required" }, { status: 403 });
  }

  const { allianceId, mapId } = await context.params;
  const map = await findActiveMap(mapId);

  if (map === null) {
    return NextResponse.json({ error: "Map was not found" }, { status: 404 });
  }

  const existing = await prisma.deedAlliance.findFirst({
    select: { id: true, mapId: true, name: true },
    where: {
      id: allianceId,
      mapId: map.id
    }
  });

  if (existing === null) {
    return NextResponse.json({ error: "Alliance was not found" }, { status: 404 });
  }

  await prisma.$transaction(async (transaction) => {
    // Deeds in a deleted alliance simply become non-allied.
    await transaction.deed.updateMany({
      data: { alliance: null },
      where: {
        alliance: existing.name,
        mapId: map.id
      }
    });
    await transaction.deedAlliance.delete({
      where: { id: existing.id }
    });
  });

  await recordAllianceAudit({
    actorUserId: viewer.id,
    allianceId: existing.id,
    allianceName: existing.name,
    changedField: "deedAllianceDeleted",
    mapId: map.id
  });

  return NextResponse.json({
    alliance: {
      id: existing.id
    }
  });
}
