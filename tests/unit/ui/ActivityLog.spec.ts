import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { ActivityLog } from "../../../src/ui/components/ActivityLog";

describe("ActivityLog", () => {
  it("renders the activity heading and joined log lines", () => {
    const el = ActivityLog({ entries: ["first", "second"] });
    expect(el.type).toBe("section");
    expect(el.props.className).toBe("log");

    const [heading, pre] = el.props.children as [ReactElement<any>, ReactElement<any>];
    expect(heading.type).toBe("h2");
    expect(heading.props.children).toBe("Activity");
    expect(pre.type).toBe("pre");
    expect(pre.props.children).toBe("first\nsecond");
  });

  it("renders an empty pre for an empty log", () => {
    const el = ActivityLog({ entries: [] });
    const [, pre] = el.props.children as [ReactElement<any>, ReactElement<any>];
    expect(pre.props.children).toBe("");
  });
});
