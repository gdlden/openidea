import { useId, useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type RefObject } from "react";
import clsx from "clsx";
import { splitArgsText } from "@/platform/commandLine";
import { useTx } from "@/platform/i18n";
import { isImeKey } from "@/platform/ime";
import { Button, IconButton, Input, List, Popup, listNavigate } from "@/ui";
import { useRowHeight } from "@/ui/density";
import type { RunConfigFieldCompletion, RunConfigTypeField } from "@/workbench/contributions";
import styles from "./Run.module.css";

const ROW_HEIGHT = 22;
const MAX_ROWS = 10;

/**
 * A run configuration's text field with an Expand button (⇧⏎) that
 * edits it in a larger editor where each line stays on one visual line and scrolls sideways,
 * so one long argument isn't mistaken for several. A field whose type completes it
 * (`complete`) offers values in a list at the caret: Enter or Tab takes one, Escape leaves it.
 */
export function ExpandableTextarea({
  label,
  value,
  placeholder,
  rows = 4,
  invalid,
  commandLine = false,
  complete,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  rows?: number;
  invalid?: boolean;
  /** Show a command line inline and one argument per line in the expanded editor. */
  commandLine?: boolean;
  /** Values offered while typing, each replacing the token at the caret. */
  complete?: RunConfigTypeField["complete"];
  onChange: (value: string) => void;
}) {
  const tx = useTx();
  const id = useId();
  const fieldRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const rowHeight = useRowHeight(ROW_HEIGHT);
  const generation = useRef(0);
  const pendingCaret = useRef<number | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [items, setItems] = useState<readonly RunConfigFieldCompletion[]>([]);
  const [active, setActive] = useState(0);
  // Configurations can already contain multiline arguments. Keep the compact
  // view on one line without stripping spaces as the user types.
  const inlineValue = commandLine && /[\r\n]/.test(value) ? splitArgsText(value).join(" ") : value;

  useLayoutEffect(() => {
    if (pendingCaret.current === null || !editorRef.current) return;
    editorRef.current.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  });

  const close = () => {
    generation.current += 1;
    setItems([]);
  };
  /** Asks the field's source for `text`; an answer for older text or another caret is dropped. */
  const request = (text: string, caret: number) => {
    if (!complete) return;
    const mine = ++generation.current;
    Promise.resolve(complete(text, caret))
      .then((answer) => {
        if (mine !== generation.current) return;
        setItems(answer);
        setActive(0);
      })
      .catch(() => undefined);
  };
  const choose = (item: RunConfigFieldCompletion | undefined) => {
    if (!item) return;
    const start = Math.max(0, Math.min(item.replaceStart, inlineValue.length));
    const end = Math.max(start, Math.min(item.replaceEnd, inlineValue.length));
    pendingCaret.current = start + item.insert.length;
    close();
    onChange(inlineValue.slice(0, start) + item.insert + inlineValue.slice(end));
    editorRef.current?.focus();
  };
  const shown = items.length > 0;
  const keyDown = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (complete && e.key === " " && e.ctrlKey) {
      e.preventDefault();
      request(inlineValue, e.currentTarget.selectionStart ?? inlineValue.length);
      return;
    }
    if (shown) {
      // Enter (without modifiers, which keep the field's own shortcuts) and Tab take the
      // active row; Escape closes the list and leaves the text alone.
      if ((e.key === "Enter" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) || e.key === "Tab") {
        e.preventDefault();
        e.stopPropagation();
        choose(items[active]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const next = listNavigate(e.key, { items, active, wrap: true });
        if (next === null) return;
        e.preventDefault();
        setActive(next);
        return;
      }
    }
    if (e.key === "Enter" && e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey && !isImeKey(e.nativeEvent)) {
      e.preventDefault();
      setExpanded(true);
    }
  };
  const fieldProps = {
    value: inlineValue,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      onChange(e.target.value);
      request(e.target.value, e.target.selectionStart ?? e.target.value.length);
    },
    onKeyDown: keyDown,
    onBlur: close,
  };
  return (
    <div
      ref={fieldRef}
      className={commandLine ? clsx(styles.inputWithButton, styles.compactTextarea) : styles.textareaWithButton}
    >
      {commandLine && !/[\r\n]/.test(inlineValue) ? (
        <Input
          ref={editorRef as RefObject<HTMLInputElement>}
          mono
          aria-label={label}
          placeholder={placeholder}
          invalid={invalid}
          {...fieldProps}
        />
      ) : (
        <textarea
          ref={editorRef as RefObject<HTMLTextAreaElement>}
          className={clsx(styles.textarea, invalid && styles.textareaInvalid)}
          aria-label={tx(label)}
          aria-invalid={invalid || undefined}
          spellCheck={false}
          placeholder={tx(placeholder)}
          rows={commandLine ? 1 : rows}
          wrap={commandLine ? "off" : undefined}
          {...fieldProps}
        />
      )}
      <IconButton
        icon={commandLine ? "list" : "expand-all"}
        size="small"
        iconSize={14}
        title="Expand (⇧⏎)"
        aria-haspopup="dialog"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      />
      <Popup
        open={shown}
        anchor={editorRef}
        onClose={close}
        autoFocus={false}
        restoreFocus={false}
        role="presentation"
        className={clsx(styles.argsPopup, styles.vmOptionsPopup)}
      >
        <div className={styles.argsListWrap} style={{ height: Math.min(MAX_ROWS, items.length) * rowHeight + 8 }}>
          <List
            id={id}
            items={items}
            getKey={(item) => `${item.insert}\u0000${item.detail ?? ""}`}
            activeIndex={active}
            onActiveChange={setActive}
            onActivate={choose}
            focusable={false}
            hoverSelects
            rowHeight={rowHeight}
            aria-label={tx("VM option completions")}
            className={styles.argsList}
            renderItem={(item) => (
              <span className={styles.argsRow} title={item.detail ? `${item.label} — ${tx(item.detail)}` : item.label}>
                <span className={styles.argsLabel}>{item.label}</span>
                {item.detail && <span className={styles.argsDetail}>{tx(item.detail)}</span>}
              </span>
            )}
          />
        </div>
      </Popup>
      {expanded && (
        <ExpandedTextPopup
          anchor={fieldRef}
          label={tx(label)}
          value={value}
          commandLine={commandLine}
          onOk={onChange}
          onClose={() => setExpanded(false)}
        />
      )}
    </div>
  );
}

function ExpandedTextPopup({
  anchor,
  label,
  value,
  commandLine,
  onOk,
  onClose,
}: {
  anchor: RefObject<HTMLDivElement | null>;
  label: string;
  value: string;
  commandLine: boolean;
  onOk: (value: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(() => (commandLine ? splitArgsText(value).join("\n") : value));
  const apply = () => {
    const next = commandLine ? splitArgsText(text).join(" ") : text;
    if (next !== value) onOk(next);
    onClose();
  };
  return (
    <Popup
      open
      anchor={anchor}
      aria-label={label}
      className={styles.expandedEditor}
      onClose={onClose}
      trapFocus
      matchWidth
      closeOnDeactivate={false}
      resizable="both"
      minWidth={240}
      minHeight={160}
    >
      <div
        className={styles.expandedEditorBody}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || isImeKey(e.nativeEvent))
            return;
          e.preventDefault();
          e.stopPropagation();
          apply();
        }}
      >
        <textarea
          className={clsx(styles.textarea, styles.expandedTextarea)}
          aria-label={label}
          spellCheck={false}
          wrap="off"
          value={text}
          data-autofocus
          onChange={(e) => setText(e.target.value)}
        />
        <div className={styles.expandedEditorActions}>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={apply}>
            OK
          </Button>
        </div>
      </div>
    </Popup>
  );
}
