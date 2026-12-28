import { describe, expect, it } from "vitest";
import type { ReactElement } from "react";
import { StatusBar, statusBarText } from "../../../src/ui/components/StatusBar";

describe("statusBarText", () => {
  it("reports offline state", () => {
    expect(statusBarText(false, 0)).toBe("backend offline · 0 app(s) installed");
  });

  it("reports online state with app count", () => {
    expect(statusBarText(true, 2)).toBe("backend online · 2 app(s) installed");
  });
});

describe("StatusBar", () => {
  it("renders a footer with the status text and a Refresh button", () => {
    const onRefresh = () => {};
    const el = StatusBar({ backendOnline: true, appCount: 3, onRefresh });
    expect(el.type).toBe("footer");
    expect(el.props.className).toBe("status-bar");

    const [status, button] = el.props.children as [ReactElement<any>, ReactElement<any>];
    expect(status.type).toBe("p");
    expect(status.props.className).toBe("backend-status online");
    expect(status.props.children).toBe("backend online · 3 app(s) installed");
    expect(button.type).toBe("button");
    expect(button.props.className).toBe("refresh-btn");
    expect(button.props.children).toBe("Refresh");
    expect(button.props.onClick).toBe(onRefresh);
  });

  it("marks the status paragraph offline when the backend is down", () => {
    const el = StatusBar({ backendOnline: false, appCount: 0, onRefresh: () => {} });
    const [status] = el.props.children as [ReactElement<any>, ReactElement<any>];
    expect(status.props.className).toBe("backend-status offline");
    expect(status.props.children).toBe("backend offline · 0 app(s) installed");
  });
});
