import { MAX_NAME_LENGTH } from "./constants";
import { err, ok, type Result } from "./result";

type DeedAllianceInput = {
  name: string;
};

export function validateDeedAllianceInput(input: unknown): Result<DeedAllianceInput> {
  if (typeof input !== "object" || input === null) {
    return err("Alliance input is required");
  }

  const rawName = (input as Record<string, unknown>).name;
  const name = typeof rawName === "string" ? rawName.trim() : "";

  if (name.length === 0) {
    return err("Alliance name is required");
  }

  if (name.length > MAX_NAME_LENGTH) {
    return err(`Alliance name must be ${MAX_NAME_LENGTH} characters or fewer`);
  }

  return ok({
    name
  });
}
