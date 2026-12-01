import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { unitPreset, type UnitPreferences } from "@/lib/units";
import { useUnits } from "./useUnits";

const auth = vi.hoisted(() => {
  const state: {
    user: { unit_preferences: Partial<UnitPreferences> } | undefined;
  } = { user: undefined };
  return state;
});

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => auth }));

beforeEach(() => {
  auth.user = undefined;
});

describe("useUnits", () => {
  it("formats in metric before an account is available", () => {
    const { result } = renderHook(() => useUnits());

    expect(result.current.formatDepth(30)).toBe("30 m");
    expect(result.current.unitLabel("pressure")).toBe("bar");
    expect(result.current.formatDistance(1500)).toBe("1.5 km");
    expect(result.current.toDisplayUnits(6, "weight")).toBe(6);
  });

  it("applies an account imperial throughout to every dimension", () => {
    auth.user = { unit_preferences: unitPreset("imperial") };
    const { result } = renderHook(() => useUnits());

    expect(result.current.formatDepth(30.48)).toBe("100 ft");
    expect(result.current.formatTemperature(0)).toBe("32°F");
    expect(result.current.unitLabel("rmv")).toBe("cuft/min");
    expect(result.current.toMetricUnits(100, "depth")).toBeCloseTo(30.48);
  });

  it("uses each family's preference for derived measurements too", () => {
    auth.user = {
      unit_preferences: {
        ...unitPreset("metric"),
        depth: "imperial",
        pressure: "imperial",
      },
    };
    const { result } = renderHook(() => useUnits());

    expect(result.current.formatDepth(30.48)).toBe("100 ft");
    expect(result.current.formatPressure(200)).toBe("2901 psi");
    expect(result.current.formatWeight(6)).toBe("6 kg");
    expect(result.current.formatTemperature(0)).toBe("0°C");
    expect(result.current.unitLabel("sac")).toBe("psi/min");
    expect(result.current.unitLabel("rmv")).toBe("L/min");
    expect(result.current.formatVisibility(30.48)).toBe("100 ft");
    expect(result.current.formatDistance(30.48)).toBe("100 ft");
    expect(result.current.formatWindSpeed(5.9)).toBe("11 kn");
    expect(result.current.formatRmv(18, { decimals: 0 })).toBe("18 L/min");
  });

  it("updates bound formatters when account preferences change", () => {
    auth.user = { unit_preferences: unitPreset("metric") };
    const { result, rerender } = renderHook(() => useUnits());
    expect(result.current.formatDepth(30.48)).toBe("30.48 m");

    auth.user = {
      unit_preferences: { ...unitPreset("metric"), depth: "imperial" },
    };
    rerender();
    expect(result.current.formatDepth(30.48)).toBe("100 ft");
    expect(result.current.unitLabel("depth")).toBe("ft");
    expect(result.current.displayNumber(30.48, "depth")).toBe("100");

    auth.user = undefined;
    rerender();
    expect(result.current.unitLabel("depth")).toBe("m");
  });
});
