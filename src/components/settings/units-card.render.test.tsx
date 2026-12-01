import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { UnitsCard } from "./units-card";
import { unitPreset, type UnitPreferences } from "@/lib/units";

const auth = vi.hoisted(() => ({
  user: {
    uuid: "user-1",
    unit_preferences: {} as UnitPreferences,
  },
  refreshUser: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/lib/api/auth", () => ({ authAPI: { updateProfile: vi.fn() } }));
const { authAPI } = await import("@/lib/api/auth");
const updateProfile = vi.mocked(authAPI.updateProfile);

beforeEach(() => {
  auth.user.unit_preferences = unitPreset("metric");
  auth.refreshUser.mockReset().mockResolvedValue(undefined);
  updateProfile.mockReset().mockResolvedValue({ message: "ok" });
});

const familyButton = (family: string, label: string) =>
  within(screen.getByRole("group", { name: family })).getByRole("button", {
    name: label,
  });

describe("UnitsCard", () => {
  it("shows a quick choice and all five families", () => {
    auth.user.unit_preferences = unitPreset("imperial");
    render(<UnitsCard />);
    expect(screen.getByRole("button", { name: /Imperial/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    for (const [family, label] of [
      ["Depth and distance", "Feet"],
      ["Pressure", "PSI"],
      ["Gas volume", "Cu ft"],
      ["Weight", "Pounds"],
      ["Temperature", "°F"],
    ]) {
      expect(familyButton(family, label)).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    }
  });

  it("sends all five families for a quick choice", async () => {
    auth.user.unit_preferences = {
      ...unitPreset("metric"),
      pressure: "imperial",
    };
    render(<UnitsCard />);
    expect(screen.getByText("Custom")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Imperial/ }));
    await waitFor(() =>
      expect(updateProfile).toHaveBeenCalledWith({
        unit_preferences: unitPreset("imperial"),
      }),
    );
    expect(auth.refreshUser).toHaveBeenCalled();
  });

  it("sends the changed family alone", async () => {
    auth.user.unit_preferences = {
      ...unitPreset("metric"),
      depth: "imperial",
    };
    render(<UnitsCard />);
    await userEvent.click(familyButton("Pressure", "PSI"));
    expect(updateProfile).toHaveBeenCalledWith({
      unit_preferences: { pressure: "imperial" },
    });
    await waitFor(() => expect(auth.refreshUser).toHaveBeenCalled());
  });

  it("shows a failed save and keeps the previous selection", async () => {
    updateProfile.mockRejectedValue(new Error("nope"));
    render(<UnitsCard />);
    await userEvent.click(familyButton("Pressure", "PSI"));
    expect(
      await screen.findByText("Failed to save. Please try again."),
    ).toBeInTheDocument();
    expect(familyButton("Pressure", "Bar")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(auth.refreshUser).not.toHaveBeenCalled();
  });

  it("disables all controls until the save and account refresh finish", async () => {
    let finish: (() => void) | undefined;
    updateProfile.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ message: "ok" });
        }),
    );
    render(<UnitsCard />);
    await userEvent.click(familyButton("Pressure", "PSI"));
    expect(familyButton("Temperature", "°F")).toBeDisabled();
    finish?.();
    await waitFor(() =>
      expect(familyButton("Temperature", "°F")).toBeEnabled(),
    );
  });
});
