import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_NOTE_CATEGORY_MARKER_SHAPE,
  DEFAULT_NOTE_CATEGORY_PIP_SIZE
} from "@/lib/domain/note-categories";
import {
  DEFAULT_USER_MAP_SETTINGS
} from "@/lib/map-settings/map-settings";
import type { NoteCategory } from "@/lib/markers/marker-types";
import { MapSettingsOverlay } from "./map-settings-overlay";

type OverlayProps = ComponentProps<typeof MapSettingsOverlay>;

type ProfileSummary = {
  name: string;
  slot: number;
  updatedAt: string;
};

const combatProfile: ProfileSummary = {
  name: "Combat",
  slot: 0,
  updatedAt: "2026-01-01T00:00:00.000Z"
};

describe("MapSettingsOverlay", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("confirms reverting to defaults with a themed dialog instead of the browser prompt", () => {
    const confirmSpy = vi.spyOn(window, "confirm");
    stubProfileFetch();
    const { props } = renderOverlay();

    fireEvent.click(screen.getByRole("button", { name: "Default" }));

    const dialog = screen.getByRole("alertdialog", { name: "Revert to defaults" });

    expect(dialog.className).toContain("map-confirm-dialog");
    expect(confirmSpy).not.toHaveBeenCalled();

    const revertButton = within(dialog).getByRole("button", { name: "Revert" });

    expect(revertButton.className).toContain("is-danger");
    expect(document.activeElement).toBe(revertButton);

    fireEvent.click(revertButton);

    expect(props.onResetSettings).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("cancels the revert dialog without resetting settings", () => {
    stubProfileFetch();
    const { props } = renderOverlay();

    fireEvent.click(screen.getByRole("button", { name: "Default" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(props.onResetSettings).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("cancels the revert dialog with the Escape key", () => {
    stubProfileFetch();
    const { props } = renderOverlay();

    fireEvent.click(screen.getByRole("button", { name: "Default" }));
    expect(screen.getByRole("alertdialog", { name: "Revert to defaults" })).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });

    expect(props.onResetSettings).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("cancels the revert dialog when the backdrop is clicked", () => {
    stubProfileFetch();
    const { container, props } = renderOverlay();

    fireEvent.click(screen.getByRole("button", { name: "Default" }));

    const backdrop = container.querySelector(".map-confirm-backdrop");

    expect(backdrop).not.toBeNull();

    fireEvent.click(backdrop as Element);

    expect(props.onResetSettings).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("confirms note category deletion with the themed dialog instead of the browser prompt", () => {
    const confirmSpy = vi.spyOn(window, "confirm");
    stubProfileFetch();
    const category: NoteCategory = {
      color: null,
      id: "cat-1",
      markerShape: DEFAULT_NOTE_CATEGORY_MARKER_SHAPE,
      name: "Hunting",
      pipSize: DEFAULT_NOTE_CATEGORY_PIP_SIZE
    };
    const { props } = renderOverlay({ noteCategories: [category], viewerIsAdmin: true });

    fireEvent.click(screen.getByRole("button", { name: "Note Categories" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete Hunting category" }));

    const dialog = screen.getByRole("alertdialog", { name: "Delete note category" });

    expect(confirmSpy).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    expect(props.onNoteCategoryDelete).toHaveBeenCalledWith("cat-1");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("lists deed alliances with their own color, defaulting to the Deeds color", () => {
    stubProfileFetch();
    const { props } = renderOverlay({
      allianceColors: { "alliance-1": "#112233" },
      alliances: [
        { id: "alliance-1", name: "Northern League" },
        { id: "alliance-2", name: "Southern Pact" }
      ]
    });

    fireEvent.click(screen.getByRole("button", { name: "Deed Alliances" }));

    const colored = screen.getByLabelText("Northern League alliance color") as HTMLInputElement;
    const inheriting = screen.getByLabelText("Southern Pact alliance color") as HTMLInputElement;

    expect(colored.value).toBe("#112233");
    expect(colored.disabled).toBe(false);
    expect(inheriting.value).toBe(DEFAULT_USER_MAP_SETTINGS.markerColors.deeds);
    // Picking a color works straight away, with no checkbox to untick first.
    expect(inheriting.disabled).toBe(false);
    expect(screen.getByTestId("alliance-color-status-alliance-1").textContent).toBe("Custom color");
    expect(screen.getByTestId("alliance-color-status-alliance-2").textContent).toContain("Using the Deeds color");

    fireEvent.change(inheriting, { target: { value: "#778899" } });

    expect(props.onAllianceColorChange).toHaveBeenCalledWith("alliance-2", "#778899");

    fireEvent.change(colored, { target: { value: "#445566" } });

    expect(props.onAllianceColorChange).toHaveBeenCalledWith("alliance-1", "#445566");

    // Only an alliance with its own color offers a reset back to the Deeds color.
    expect(screen.queryByRole("button", { name: "Reset Southern Pact alliance color" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Reset Northern League alliance color" }));

    expect(props.onAllianceColorChange).toHaveBeenCalledWith("alliance-1", null);
  });

  it("creates, renames and (for admins only) deletes alliances", async () => {
    stubProfileFetch();
    const alliance = { id: "alliance-1", name: "Northern League" };
    const { props } = renderOverlay({ alliances: [alliance], viewerIsAdmin: false });
    vi.mocked(props.onAllianceCreate).mockResolvedValue({ alliance, ok: true });
    vi.mocked(props.onAllianceUpdate).mockResolvedValue({ alliance, ok: true });

    fireEvent.click(screen.getByRole("button", { name: "Deed Alliances" }));
    fireEvent.click(screen.getByRole("button", { name: "Add alliance" }));
    fireEvent.change(screen.getByLabelText("New alliance name"), { target: { value: "Eastern Accord" } });
    fireEvent.click(screen.getByRole("button", { name: "Create alliance" }));

    await waitFor(() => expect(props.onAllianceCreate).toHaveBeenCalledWith({ name: "Eastern Accord" }));

    fireEvent.change(screen.getByLabelText("Northern League alliance name"), { target: { value: "Northern Union" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Northern League alliance" }));

    expect(props.onAllianceUpdate).toHaveBeenCalledWith("alliance-1", { name: "Northern Union" });
    expect(screen.queryByRole("button", { name: "Delete Northern League alliance" })).toBeNull();
  });

  it("confirms alliance deletion for admins", () => {
    stubProfileFetch();
    const { props } = renderOverlay({
      alliances: [{ id: "alliance-1", name: "Northern League" }],
      viewerIsAdmin: true
    });

    fireEvent.click(screen.getByRole("button", { name: "Deed Alliances" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete Northern League alliance" }));

    const dialog = screen.getByRole("alertdialog", { name: "Delete alliance" });

    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    expect(props.onAllianceDelete).toHaveBeenCalledWith("alliance-1");
  });

  it("loads the profile list and renders filled and empty slots", async () => {
    const fetchMock = stubProfileFetch({ profiles: [combatProfile] });
    renderOverlay();

    expect(await screen.findByText("Combat")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith("/api/maps/map-celebration/settings/profiles");

    const filledRow = screen.getByTestId("profile-slot-0");

    expect(within(filledRow).getByRole("button", { name: "Load Combat" })).toBeTruthy();
    expect(within(filledRow).getByRole("button", { name: "Overwrite Combat" })).toBeTruthy();
    expect(within(filledRow).getByRole("button", { name: "Rename Combat" })).toBeTruthy();
    expect(screen.getByPlaceholderText("Profile 2")).toBeTruthy();
    expect(screen.getByPlaceholderText("Profile 3")).toBeTruthy();
  });

  it("saves the current settings into an empty slot with the entered name", async () => {
    const fetchMock = stubProfileFetch();
    renderOverlay();

    const row = screen.getByTestId("profile-slot-1");

    fireEvent.change(within(row).getByLabelText("Profile 2 name"), { target: { value: "Hunting" } });
    fireEvent.click(within(row).getByRole("button", { name: "Save profile to slot 2" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/maps/map-celebration/settings/profiles/1", {
        body: JSON.stringify({ name: "Hunting" }),
        headers: { "content-type": "application/json" },
        method: "PUT"
      })
    );
  });

  it("flushes pending settings before snapshotting them into a profile", async () => {
    const fetchMock = stubProfileFetch();
    let resolveFlush: () => void = () => undefined;
    const onFlushPendingSettings = vi.fn(() => new Promise<void>((resolve) => {
      resolveFlush = resolve;
    }));
    renderOverlay({ onFlushPendingSettings });

    const row = screen.getByTestId("profile-slot-1");

    fireEvent.click(within(row).getByRole("button", { name: "Save profile to slot 2" }));

    await waitFor(() => expect(onFlushPendingSettings).toHaveBeenCalledTimes(1));
    expect(fetchMock).not.toHaveBeenCalledWith("/api/maps/map-celebration/settings/profiles/1", expect.anything());

    resolveFlush();

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/maps/map-celebration/settings/profiles/1", expect.objectContaining({
        method: "PUT"
      }))
    );
  });

  it("overwrites a filled slot with its current name", async () => {
    const fetchMock = stubProfileFetch({ profiles: [combatProfile] });
    renderOverlay();

    fireEvent.click(await screen.findByRole("button", { name: "Overwrite Combat" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/maps/map-celebration/settings/profiles/0", {
        body: JSON.stringify({ name: "Combat" }),
        headers: { "content-type": "application/json" },
        method: "PUT"
      })
    );
  });

  it("renames a filled slot through the inline edit form", async () => {
    const fetchMock = stubProfileFetch({ profiles: [combatProfile] });
    renderOverlay();

    fireEvent.click(await screen.findByRole("button", { name: "Rename Combat" }));

    const row = screen.getByTestId("profile-slot-0");
    const nameInput = within(row).getByLabelText("Profile 1 name");

    expect(nameInput).toHaveProperty("value", "Combat");

    fireEvent.change(nameInput, { target: { value: "Raid night" } });
    fireEvent.click(within(row).getByRole("button", { name: "Save profile 1 name" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/maps/map-celebration/settings/profiles/0", {
        body: JSON.stringify({ name: "Raid night" }),
        headers: { "content-type": "application/json" },
        method: "PATCH"
      })
    );
  });

  it("loads a slot and applies its settings through the callback", async () => {
    const profileSettings = {
      ...DEFAULT_USER_MAP_SETTINGS,
      markerVisibility: {
        ...DEFAULT_USER_MAP_SETTINGS.markerVisibility,
        towers: false
      },
      searchLinesEnabled: true
    };
    const fetchMock = stubProfileFetch({
      profiles: [combatProfile],
      slotSettings: { 0: profileSettings }
    });
    const { props } = renderOverlay();

    fireEvent.click(await screen.findByRole("button", { name: "Load Combat" }));

    await waitFor(() => expect(props.onLoadSettings).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith("/api/maps/map-celebration/settings/profiles/0");
    expect(props.onLoadSettings).toHaveBeenCalledWith(expect.objectContaining({
      markerVisibility: expect.objectContaining({ towers: false }),
      searchLinesEnabled: true
    }));
  });
});

function renderOverlay(overrides: Partial<OverlayProps> = {}) {
  const props: OverlayProps = {
    allianceColors: {},
    alliances: [],
    isOpen: true,
    mapId: "map-celebration",
    markerColors: DEFAULT_USER_MAP_SETTINGS.markerColors,
    markerOpacities: DEFAULT_USER_MAP_SETTINGS.markerOpacities,
    markerVisibility: DEFAULT_USER_MAP_SETTINGS.markerVisibility,
    noteCategories: [],
    noteCategoryColors: {},
    noteCategoryMarkerShapes: {},
    noteCategoryPipSizes: {},
    roadwayEditMode: false,
    searchLinesEnabled: false,
    tileHighlight: DEFAULT_USER_MAP_SETTINGS.tileHighlight,
    viewerCanWrite: true,
    viewerIsAdmin: false,
    onAllianceColorChange: vi.fn(),
    onAllianceCreate: vi.fn(),
    onAllianceDelete: vi.fn(),
    onAllianceUpdate: vi.fn(),
    onLoadSettings: vi.fn(),
    onMarkerColorsChange: vi.fn(),
    onMarkerOpacitiesChange: vi.fn(),
    onMarkerVisibilityChange: vi.fn(),
    onNoteCategoryColorChange: vi.fn(),
    onNoteCategoryCreate: vi.fn(async () => ({ error: null, ok: false as const })),
    onNoteCategoryDelete: vi.fn(async () => true),
    onNoteCategoryMarkerShapeChange: vi.fn(),
    onNoteCategoryPipSizeChange: vi.fn(),
    onNoteCategoryUpdate: vi.fn(async () => ({ error: null, ok: false as const })),
    onOpenChange: vi.fn(),
    onResetSettings: vi.fn(),
    onRoadwayEditModeChange: vi.fn(),
    onSearchLinesEnabledChange: vi.fn(),
    onTileHighlightChange: vi.fn(),
    ...overrides
  };
  const result = render(<MapSettingsOverlay {...props} />);

  return { ...result, props };
}

function stubProfileFetch({
  profiles = [],
  slotSettings = {}
}: {
  profiles?: ProfileSummary[];
  slotSettings?: Record<number, unknown>;
} = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const slotMatch = /\/settings\/profiles\/(\d+)$/.exec(url);

    if (slotMatch === null) {
      return jsonResponse({ profiles });
    }

    const slot = Number(slotMatch[1]);

    if (method === "GET") {
      const settings = slotSettings[slot];

      if (settings === undefined) {
        return jsonResponse({ error: "Profile not found" }, 404);
      }

      const profile = profiles.find((entry) => entry.slot === slot);

      return jsonResponse({
        profile: {
          name: profile?.name ?? `Profile ${slot + 1}`,
          settings,
          slot
        }
      });
    }

    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as { name?: string }) : {};

    return jsonResponse(
      { profile: { name: body.name ?? `Profile ${slot + 1}`, settings: {}, slot } },
      method === "PUT" ? 201 : 200
    );
  });

  vi.stubGlobal("fetch", fetchMock);

  return fetchMock;
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    json: async () => body,
    ok: status >= 200 && status < 300,
    status
  } as unknown as Response;
}
