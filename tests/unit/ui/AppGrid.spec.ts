import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import type { InstalledApp } from "../../../src/shared/ipc";
import { AppCard, type AppCardHandlers } from "../../../src/ui/components/AppCard";
import { AppGrid } from "../../../src/ui/components/AppGrid";

const handlers: AppCardHandlers = {
  onStart: () => {},
  onStop: () => {},
  onUninstall: () => {},
};

const apps: InstalledApp[] = [
  { id: "alpha", sizeBytes: 10, name: "Alpha", version: "1.0.0" },
  { id: "beta", sizeBytes: 20 },
];

describe("AppGrid", () => {
  it("renders one AppCard per installed app inside a grid section", () => {
    const el = AppGrid({ apps, handlers });
    expect(el.type).toBe("section");
    expect(el.props.className).toBe("app-grid");

    const cards = el.props.children as ReactElement<any>[];
    expect(cards).toHaveLength(apps.length);
    cards.forEach((card, i) => {
      expect(card.type).toBe(AppCard);
      expect(card.props.app).toEqual(apps[i]);
      expect(card.props.handlers).toBe(handlers);
    });
  });

  it("renders an empty section when nothing is installed", () => {
    const el = AppGrid({ apps: [], handlers });
    expect(el.type).toBe("section");
    expect(el.props.className).toBe("app-grid");
    expect(el.props.children).toEqual([]);
  });
});
