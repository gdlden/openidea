import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { ExpandableTextarea } from "./ExpandableTextarea";
import { vmOptionsSuggestions } from "./vmOptionsCompletion";

afterEach(cleanup);

const LONG = "-Ddemo.endpoint=https://example.com/demo/environments/local/feature-flags/configuration/versions/current";
const VALUE = `-Xmx512m\n${LONG}\n-Ddemo.mode=local`;

function editors() {
  return screen.getAllByRole("textbox", { name: "VM options" }) as HTMLTextAreaElement[];
}

it("edits in an expanded editor that keeps each line on one visual line", () => {
  const onChange = vi.fn();
  render(<ExpandableTextarea label="VM options" value={VALUE} onChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Expand (⇧⏎)" }));
  const expanded = editors()[1]!;
  expect(expanded.value).toBe(VALUE);
  expect(expanded.getAttribute("wrap")).toBe("off");
  fireEvent.change(expanded, { target: { value: `${VALUE}\n-Dextra=1` } });
  fireEvent.click(screen.getByRole("button", { name: "OK" }));
  expect(onChange).toHaveBeenCalledWith(`${VALUE}\n-Dextra=1`);
  expect(editors()).toHaveLength(1);
});

it("leaves the value alone on Cancel or OK without edits, and opens with Shift+Enter", () => {
  const onChange = vi.fn();
  render(<ExpandableTextarea label="VM options" value={VALUE} onChange={onChange} />);
  fireEvent.keyDown(editors()[0]!, { key: "Enter", shiftKey: true });
  fireEvent.change(editors()[1]!, { target: { value: "-Xmx1g" } });
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(editors()).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Expand (⇧⏎)" }));
  fireEvent.click(screen.getByRole("button", { name: "OK" }));
  expect(onChange).not.toHaveBeenCalled();
});

function VmOptions({ initial = "" }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <ExpandableTextarea
      label="VM options"
      value={value}
      onChange={setValue}
      complete={(text, caret) => vmOptionsSuggestions(text, caret)}
    />
  );
}

const completions = () => screen.queryByRole("listbox", { name: "VM option completions" });

it("offers VM options while typing and inserts the chosen one", async () => {
  render(<VmOptions />);
  const field = editors()[0]!;
  fireEvent.change(field, { target: { value: "-Dspring.application.n", selectionStart: 22 } });
  await screen.findByRole("listbox", { name: "VM option completions" });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(field.value).toBe("-Dspring.application.name=");
  expect(completions()).toBeNull();
  // The caret sits after the inserted option, ready for its value.
  expect(field.selectionStart).toBe(26);
});

it("opens the list on Ctrl+Space without waiting for a keystroke", async () => {
  render(<VmOptions initial="-Xmx1g -Dspring." />);
  const field = editors()[0]!;
  field.setSelectionRange(17, 17);
  fireEvent.keyDown(field, { key: " ", ctrlKey: true });
  await screen.findByRole("listbox", { name: "VM option completions" });
  fireEvent.keyDown(field, { key: "Escape" });
  expect(completions()).toBeNull();
  expect(field.value).toBe("-Xmx1g -Dspring.");
});
