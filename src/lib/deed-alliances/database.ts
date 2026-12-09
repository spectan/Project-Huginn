import { createAuditRecorder } from "@/lib/db/audit-recorder";
import { assertNoCoordinateMetadata } from "@/lib/domain/audit";

export { findActiveMap } from "@/lib/note-categories/database";

export type AllianceRecord = {
  id: string;
  name: string;
};

export function serializeAlliance(alliance: AllianceRecord): AllianceRecord {
  return {
    id: alliance.id,
    name: alliance.name
  };
}

const recordAudit = createAuditRecorder();

/** Records a MAP_UPDATED audit event for a deed alliance change. */
export async function recordAllianceAudit(input: {
  actorUserId: string;
  allianceId: string;
  allianceName: string;
  changedField: string;
  mapId: string;
}): Promise<void> {
  const metadata = {
    allianceId: input.allianceId,
    allianceName: input.allianceName,
    changedField: input.changedField
  };

  assertNoCoordinateMetadata(metadata);

  await recordAudit({
    action: "MAP_UPDATED",
    actorUserId: input.actorUserId,
    mapId: input.mapId,
    metadata,
    targetId: input.mapId,
    targetType: "MAP"
  });
}
