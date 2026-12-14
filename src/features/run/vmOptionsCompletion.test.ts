import { describe, expect, it } from "vitest";
import {
  propertiesKeys,
  propertyKeys,
  vmOptionTokenAt,
  vmOptionsSuggestions,
  yamlKeys,
  type VmOptionCandidate,
} from "./vmOptionsCompletion";

const labels = (items: ReturnType<typeof vmOptionsSuggestions>) => items.map((item) => item.label);

describe("the token at the caret", () => {
  it("is the option being typed, even in the middle of the field", () => {
    expect(vmOptionTokenAt("-Xmx1g -Dspring.", 16)).toEqual({ start: 7, end: 16, text: "-Dspring." });
    expect(vmOptionTokenAt("-Xmx1g -Dspring.", 12)).toEqual({ start: 7, end: 16, text: "-Dspring." });
    expect(vmOptionTokenAt("-Xmx1g -Dspring. -ea", 10)).toEqual({ start: 7, end: 16, text: "-Dspring." });
  });

  it("is null between options and at the start of a line", () => {
    expect(vmOptionTokenAt("", 0)).toBeNull();
    expect(vmOptionTokenAt("-Xmx1g ", 8)).toBeNull();
    expect(vmOptionTokenAt("-Xmx1g\n", 7)).toBeNull();
  });
});

describe("completions", () => {
  it("offers JVM flags for a token that starts with -", () => {
    const items = vmOptionsSuggestions("-", 1);
    expect(labels(items)).toContain("-Xmx");
    expect(labels(items)).toContain("-ea");
    expect(items.every((item) => item.replaceStart === 0 && item.replaceEnd === 1)).toBe(true);
    expect(labels(vmOptionsSuggestions("-Xm", 3))).toEqual(expect.arrayContaining(["-Xmn", "-Xms", "-Xmx"]));
  });

  it("offers Spring Boot and JDK system properties after -D", () => {
    const items = vmOptionsSuggestions("-Dspring.", 9);
    expect(labels(items)).toContain("-Dspring.application.name=");
    expect(labels(items)).toContain("-Dspring.profiles.active=");
    expect(labels(items).every((label) => label.startsWith("-Dspring."))).toBe(true);
    expect(items.every((item) => item.replaceStart === 0 && item.replaceEnd === 9)).toBe(true);
    expect(items.find((item) => item.label === "-Dspring.application.name=")?.detail).toBe("Spring Boot property");

    const jdk = vmOptionsSuggestions("-Dfile.", 7);
    expect(labels(jdk)).toContain("-Dfile.encoding=");
    expect(jdk.find((item) => item.label === "-Dfile.encoding=")?.detail).toBe("System property");
  });

  it("replaces only the option at the caret", () => {
    const [first] = vmOptionsSuggestions("-Xmx1g -Dspring. -ea", 12);
    expect(first).toMatchObject({ replaceStart: 7, replaceEnd: 16 });
    const text = "-Xmx1g -Dspring. -ea";
    const next = text.slice(0, first!.replaceStart) + first!.insert + text.slice(first!.replaceEnd);
    expect(next).toBe("-Xmx1g -Dspring.application.name= -ea");
  });

  it("offers nothing outside an option, or once a property has its value", () => {
    for (const text of ["", " ", "spring."]) expect(vmOptionsSuggestions(text, text.length)).toEqual([]);
    const valued = "-Dspring.profiles.active=dev";
    expect(vmOptionsSuggestions(valued, valued.length)).toEqual([]);
  });

  it("joins the project's own keys, without repeating a catalog property", () => {
    const extra: VmOptionCandidate[] = [
      { insert: "-Dacme.widget.count=", detail: "application.yml" },
      { insert: "-Dspring.application.name=", detail: "application.properties" },
    ];
    const items = vmOptionsSuggestions("-D", 2, extra);
    expect(items.find((item) => item.label === "-Dacme.widget.count=")).toMatchObject({ detail: "application.yml" });
    const catalog = items.filter((item) => item.label === "-Dspring.application.name=");
    expect(catalog).toHaveLength(1);
    expect(catalog[0]!.detail).toBe("Spring Boot property");

    const acme = vmOptionsSuggestions("-Dacme.", 7, extra);
    expect(labels(acme)).toEqual(["-Dacme.widget.count="]);
  });
});

describe("configuration keys of the open project", () => {
  it("reads the keys of a .properties file", () => {
    expect(
      propertiesKeys("# comment\nspring.application.name=demo\nserver.port: 8080\n\n!other\napp.mode = local\n"),
    ).toEqual(["spring.application.name", "server.port", "app.mode"]);
  });

  it("reads the leaf keys of a YAML file", () => {
    expect(
      yamlKeys(
        "server:\n  port: 8080\nspring:\n  application:\n    name: demo\n  profiles:\n    active: dev\n---\napp:\n  mode: local\n",
      ),
    ).toEqual(["server.port", "spring.application.name", "spring.profiles.active", "app.mode"]);
  });

  it("reads a YAML key whose value is a list, and skips the list's items", () => {
    expect(yamlKeys("spring:\n  profiles:\n    include:\n      - dev\n    group:\n      dev: local\n")).toEqual([
      "spring.profiles.include",
      "spring.profiles.group.dev",
    ]);
  });

  it("takes the format from the file name", () => {
    expect(propertyKeys("a.b=1", "properties")).toEqual(["a.b"]);
    expect(propertyKeys("a:\n  b: 1\n", "yaml")).toEqual(["a.b"]);
  });
});
