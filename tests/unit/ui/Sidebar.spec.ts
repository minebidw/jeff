import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import type { InstalledApp } from "../../../src/shared/ipc";
import { Sidebar } from "../../../src/ui/components/Sidebar";

const apps: InstalledApp[] = [
  { id: "alpha", sizeBytes: 10, name: "Alpha", version: "1.0.0" },
  { id: "beta", sizeBytes: 20 },
];

describe("Sidebar", () => {
  it("renders the title and one entry per installed app", () => {
    const el = Sidebar({ apps, phases: {}, selectedId: null, onSelect: () => {} });
    expect(el.type).toBe("aside");
    expect(el.props.className).toBe("sidebar");

    const [title, nav] = el.props.children as [ReactElement<any>, ReactElement<any>];
    expect(title.type).toBe("h2");
    expect(title.props.className).toBe("sidebar-title");
    // JSX text + expression children arrive as an array, not one string.
    expect(title.props.children).toEqual(["Installed apps (", 2, ")"]);

    expect(nav.type).toBe("nav");
    expect(nav.props.className).toBe("sidebar-list");
    const items = nav.props.children as ReactElement<any>[];
    expect(items).toHaveLength(2);

    const [name, meta] = items[0].props.children as [ReactElement<any>, ReactElement<any>];
    expect(items[0].props.className).toBe("sidebar-item");
    expect(name.type).toBe("span");
    expect(name.props.className).toBe("sidebar-item-name");
    expect(name.props.children).toBe("Alpha");

    const [version, phase] = meta.props.children as [ReactElement<any>, ReactElement<any>];
    expect(version.props.className).toBe("sidebar-item-version");
    expect(version.props.children).toBe("1.0.0");
    expect(phase.props.className).toBe("sidebar-phase");
    expect(phase.props["data-phase"]).toBe("idle");
    expect(phase.props.children).toBe("idle");
  });

  it("falls back to the id for name and the idle phase when unrecorded", () => {
    const el = Sidebar({ apps, phases: {}, selectedId: null, onSelect: () => {} });
    const [, nav] = el.props.children as [ReactElement<any>, ReactElement<any>];
    const items = nav.props.children as ReactElement<any>[];

    const [name, meta] = items[1].props.children as [ReactElement<any>, ReactElement<any>];
    expect(name.props.children).toBe("beta");
    const metaChildren = meta.props.children as unknown[];
    expect(metaChildren).toHaveLength(2);
    expect(metaChildren[0]).toBe(false); // no version -> version span not rendered
    const phase = metaChildren[1] as ReactElement<any>;
    expect(phase.props["data-phase"]).toBe("idle");
  });

  it("marks the selected entry and reports clicks through onSelect", () => {
    const seen: string[] = [];
    const el = Sidebar({
      apps,
      phases: { alpha: { phase: "running" } },
      selectedId: "beta",
      onSelect: (appId) => seen.push(appId),
    });
    const [, nav] = el.props.children as [ReactElement<any>, ReactElement<any>];
    const items = nav.props.children as ReactElement<any>[];

    expect(items[0].props.className).toBe("sidebar-item");
    expect(items[1].props.className).toBe("sidebar-item selected");

    const [, meta] = items[0].props.children as [ReactElement<any>, ReactElement<any>];
    const phase = (meta.props.children as unknown[])[1] as ReactElement<any>;
    expect(phase.props["data-phase"]).toBe("running");

    items[1].props.onClick();
    expect(seen).toEqual(["beta"]);
  });

  it("renders an empty hint when nothing is installed", () => {
    const el = Sidebar({ apps: [], phases: {}, selectedId: null, onSelect: () => {} });
    const [, nav] = el.props.children as [ReactElement<any>, ReactElement<any>];
    const hint = nav.props.children as ReactElement<any>;
    expect(hint.type).toBe("p");
    expect(hint.props.className).toBe("sidebar-empty");
    expect(hint.props.children).toBe("No apps installed yet.");
  });
});
