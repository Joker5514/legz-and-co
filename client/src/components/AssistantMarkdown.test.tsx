import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AssistantMarkdown } from "./AssistantMarkdown";

const render = (md: string) =>
  renderToStaticMarkup(<AssistantMarkdown>{md}</AssistantMarkdown>);

describe("AssistantMarkdown (streamdown replacement)", () => {
  it("renders the recommendation shape the assistant actually sends", () => {
    const html = render(
      "Here are my top 2 recommendations for you:\n\n• **Classic Tee** - $24\n• **Logo Hoodie** - $48\n\nWould you like more details?"
    );
    expect(html).toContain("<strong>Classic Tee</strong>");
    expect(html).toContain("<li>");
    expect(html).toContain("Would you like more details?");
  });

  it("renders headings, emphasis, code, lists, quote and rule", () => {
    const html = render(
      "# Sizes\nTry *slim* or ~~baggy~~ `XL`.\n\n1. Pick a color\n2. Add art\n\n> Ships in 3 days\n\n---\nDone"
    );
    expect(html).toContain("<h3");
    expect(html).toContain("<em>slim</em>");
    expect(html).toContain("<del>baggy</del>");
    expect(html).toContain("<code");
    expect(html).toContain("<ol");
    expect(html).toContain("<blockquote");
    expect(html).toContain("<hr");
  });

  it("renders GFM tables and fenced code verbatim (no shiki/mermaid)", () => {
    const html = render(
      "| Size | Price |\n| --- | --- |\n| M | $24 |\n\n```mermaid\ngraph TD; A-->B\n```"
    );
    expect(html).toContain("<table");
    expect(html).toContain("<th");
    expect(html).toContain("$24");
    expect(html).toContain("<pre");
    expect(html).toContain("graph TD; A--&gt;B");
  });

  it("escapes raw HTML instead of executing it", () => {
    const html = render(
      "Hi <script>alert(1)</script> <img src=x onerror=alert(1)>"
    );
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
  });

  it("only links safe URLs; javascript:/data: degrade to text", () => {
    const html = render(
      "[Shop](/products) [Site](https://example.com) [Bad](javascript:alert(1)) [Data](data:text/html,hi)"
    );
    expect(html).toContain('href="/products"');
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("data:text");
    expect(html).toContain("Bad");
  });

  it("leaves unterminated streaming markup literal and handles empty input", () => {
    expect(render("Working on **your order")).toContain("**your order");
    expect(render("")).not.toContain("<p");
  });
});
