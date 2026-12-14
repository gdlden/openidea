/**
 * Completion in a VM options field: the JVM flags people type there, the `-D` system
 * properties a Spring Boot application reads (`-Dspring.profiles.active=…`), and the keys
 * of the project's own `application.properties` / `.yml` files. The token at the caret is
 * replaced, so the options around it and the values already typed stay as they are.
 */
import { call, commands } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useBuildPresentation } from "@/platform/projectPresentation";
import type { RunConfigFieldCompletion } from "@/workbench/contributions";

/** A value offered while typing, before it is matched against the token at the caret. */
export interface VmOptionCandidate {
  /** Text replacing the token; a `-D` property ends in `=` so its value can be typed next. */
  insert: string;
  /** Shown at the row's end: a source-text key, or the file a project key came from. */
  detail?: string;
}

/** Rows kept from one query; the list scrolls, and more would only be noise. */
const MAX_ITEMS = 100;

/** Detail of a Spring Boot property (source-text key). */
const PROPERTY = "Spring Boot property";
/** Detail of a JDK system property (source-text key). */
const SYSTEM = "System property";

const flags = (...insert: string[]): VmOptionCandidate[] => insert.map((text) => ({ insert: text }));
const properties = (detail: string, keys: readonly string[]): VmOptionCandidate[] =>
  keys.map((key) => ({ insert: `-D${key}=`, detail }));

/** Flags offered for a token that starts with `-` (other than `-D`). */
const JVM_FLAGS: readonly VmOptionCandidate[] = flags(
  "-Xms",
  "-Xmx",
  "-Xss",
  "-Xmn",
  "-XX:MaxMetaspaceSize=",
  "-XX:MetaspaceSize=",
  "-XX:MaxDirectMemorySize=",
  "-XX:ReservedCodeCacheSize=",
  "-XX:ParallelGCThreads=",
  "-XX:ConcGCThreads=",
  "-XX:+UseG1GC",
  "-XX:+UseZGC",
  "-XX:+UseParallelGC",
  "-XX:+UseSerialGC",
  "-XX:+UseStringDeduplication",
  "-XX:+HeapDumpOnOutOfMemoryError",
  "-XX:HeapDumpPath=",
  "-XX:+ExitOnOutOfMemoryError",
  "-XX:+DisableExplicitGC",
  "-XX:+AlwaysPreTouch",
  "-XX:-OmitStackTraceInFastThrow",
  "-XX:TieredStopAtLevel=1",
  "-XX:+EnableDynamicAgentLoading",
  "-XX:+AllowEnhancedClassRedefinition",
  "-Xlog:gc",
  "-Xlog:gc*",
  "-verbose:gc",
  "-verbose:class",
  "-ea",
  "-da",
  "-server",
  "-client",
  "-javaagent:",
  "--add-opens",
  "--add-exports",
  "--add-modules",
  "--enable-preview",
  "--enable-native-access=ALL-UNNAMED",
);

/** Spring Boot properties worth setting on the command line, in the order IDEA groups them. */
const SPRING_BOOT_PROPERTIES: readonly VmOptionCandidate[] = properties(PROPERTY, [
  "spring.application.name",
  "spring.profiles.active",
  "spring.profiles.include",
  "spring.profiles.group",
  "spring.profiles.default",
  "spring.config.name",
  "spring.config.location",
  "spring.config.additional-location",
  "spring.config.import",
  "spring.main.banner-mode",
  "spring.main.web-application-type",
  "spring.main.lazy-initialization",
  "spring.main.allow-bean-definition-overriding",
  "spring.output.ansi.enabled",
  "spring.banner.location",
  "spring.messages.basename",
  "spring.messages.encoding",
  "spring.devtools.restart.enabled",
  "spring.devtools.livereload.enabled",
  "spring.devtools.restart.additional-paths",
  "spring.web.resources.static-locations",
  "spring.webflux.base-path",
  "spring.mvc.servlet.path",
  "spring.mvc.static-path-pattern",
  "spring.servlet.multipart.max-file-size",
  "spring.servlet.multipart.max-request-size",
  "spring.jackson.date-format",
  "spring.jackson.time-zone",
  "spring.jackson.default-property-inclusion",
  "spring.jackson.serialization.write-dates-as-timestamps",
  "spring.datasource.url",
  "spring.datasource.username",
  "spring.datasource.password",
  "spring.datasource.driver-class-name",
  "spring.datasource.hikari.maximum-pool-size",
  "spring.jpa.hibernate.ddl-auto",
  "spring.jpa.show-sql",
  "spring.jpa.open-in-view",
  "spring.jpa.database-platform",
  "spring.jpa.properties.hibernate.format_sql",
  "spring.sql.init.mode",
  "spring.flyway.enabled",
  "spring.liquibase.enabled",
  "spring.cache.type",
  "spring.cache.cache-names",
  "spring.data.redis.host",
  "spring.data.redis.port",
  "spring.data.redis.password",
  "spring.rabbitmq.host",
  "spring.rabbitmq.port",
  "spring.kafka.bootstrap-servers",
  "spring.mail.host",
  "spring.mail.port",
  "spring.mail.username",
  "spring.mail.password",
  "spring.security.user.name",
  "spring.security.user.password",
  "spring.thymeleaf.cache",
  "spring.thymeleaf.prefix",
  "spring.thymeleaf.suffix",
  "spring.cloud.config.uri",
  "server.port",
  "server.address",
  "server.servlet.context-path",
  "server.servlet.session.timeout",
  "server.error.include-message",
  "server.error.include-stacktrace",
  "server.compression.enabled",
  "server.ssl.enabled",
  "server.tomcat.threads.max",
  "server.tomcat.max-connections",
  "management.server.port",
  "management.endpoints.web.exposure.include",
  "management.endpoint.health.show-details",
  "logging.level.root",
  "logging.level.org.springframework",
  "logging.file.name",
  "logging.config",
  "logging.pattern.console",
]);

/** JDK system properties that show up on a run configuration's command line. */
const JDK_PROPERTIES: readonly VmOptionCandidate[] = properties(SYSTEM, [
  "file.encoding",
  "stdout.encoding",
  "stderr.encoding",
  "sun.stdout.encoding",
  "sun.stderr.encoding",
  "java.awt.headless",
  "user.timezone",
  "user.language",
  "user.country",
  "java.security.egd",
  "java.net.preferIPv4Stack",
  "jdk.tls.client.protocols",
  "jdk.attach.allowAttachSelf",
]);

/** The token of the VM options text the caret is in, e.g. `-Dspring.` with the caret inside it. */
export function vmOptionTokenAt(text: string, caret: number): { start: number; end: number; text: string } | null {
  const boundary = (c: string | undefined) => c === undefined || /\s/.test(c);
  let start = Math.min(Math.max(caret, 0), text.length);
  let end = start;
  while (start > 0 && !boundary(text[start - 1])) start--;
  while (end < text.length && !boundary(text[end])) end++;
  const token = text.slice(start, end);
  return token ? { start, end, text: token } : null;
}

/**
 * Completions for the token at `caret`, each one replacing that token; `extra` are further
 * `-D` properties (the project's own). Nothing is offered outside an option being typed,
 * or once a property has its value.
 */
export function vmOptionsSuggestions(
  text: string,
  caret: number,
  extra: readonly VmOptionCandidate[] = [],
): RunConfigFieldCompletion[] {
  const token = vmOptionTokenAt(text, caret);
  if (!token || !token.text.startsWith("-")) return [];
  const query = token.text.toLowerCase();
  const forProperty = query.startsWith("-d");
  if (forProperty && query.slice(2).includes("=")) return [];
  const seen = new Set<string>();
  const items: RunConfigFieldCompletion[] = [];
  for (const candidate of forProperty ? [...SPRING_BOOT_PROPERTIES, ...JDK_PROPERTIES, ...extra] : JVM_FLAGS) {
    if (seen.has(candidate.insert) || !candidate.insert.toLowerCase().startsWith(query)) continue;
    seen.add(candidate.insert);
    items.push({
      label: candidate.insert,
      insert: candidate.insert,
      ...(candidate.detail ? { detail: candidate.detail } : {}),
      replaceStart: token.start,
      replaceEnd: token.end,
    });
  }
  return items.sort((a, b) => a.label.localeCompare(b.label)).slice(0, MAX_ITEMS);
}

/** The keys of a `.properties` file, in file order. */
export function propertiesKeys(text: string): string[] {
  const keys: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("!")) continue;
    const match = /^([^\s=:#!]+)\s*[=:]/.exec(trimmed);
    if (match) keys.push(match[1]!);
  }
  return keys;
}

/** The dotted keys of the mappings in a YAML file, one per leaf, in file order. */
export function yamlKeys(text: string): string[] {
  const keys: string[] = [];
  const stack: Array<{ indent: number; key: string }> = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    if (/^\s*(---|\.\.\.)\s*$/.test(raw)) {
      stack.length = 0;
      continue;
    }
    if (!raw.trim() || /^\s*#/.test(raw) || /^\s*-\s/.test(raw)) continue;
    const match = /^(\s*)([^\s#][^:#]*?)\s*:(?:\s+(.*))?$/.exec(raw);
    if (!match) continue;
    const indent = match[1]!.length;
    const key = match[2]!.replace(/^(['"])(.*)\1$/, "$2");
    while (stack.length && stack[stack.length - 1]!.indent >= indent) stack.pop();
    stack.push({ indent, key });
    // `key:` alone opens a mapping; `key: value`, `key: {}`, `key: |` and `key:` with a list
    // below it (`spring.profiles.include:`) name a property.
    if (match[3] !== undefined || (nextLine(lines, i + 1)?.trim() ?? "").startsWith("- ")) {
      keys.push(stack.map((entry) => entry.key).join("."));
    }
  }
  return keys;
}

/** The first line after `from` that is neither blank nor a comment. */
function nextLine(lines: readonly string[], from: number): string | undefined {
  for (let i = from; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.trim() || /^\s*#/.test(line)) continue;
    return line;
  }
  return undefined;
}

/** The property keys `text` defines, by file format. */
export function propertyKeys(text: string, format: "properties" | "yaml"): string[] {
  return format === "yaml" ? yamlKeys(text) : propertiesKeys(text);
}

const RESOURCE_FILE = /^application(?:-[\w.-]+)?\.(?:properties|ya?ml)$/i;

async function readText(path: string): Promise<string | null> {
  try {
    return await call(commands.fsReadText(path));
  } catch {
    return null;
  }
}

/** The configuration files directly in `dir` (`application.properties`, `application-dev.yml`, …). */
async function readResourceDir(dir: string): Promise<VmOptionCandidate[]> {
  let entries;
  try {
    entries = await call(commands.fsReadDir(dir));
  } catch {
    return [];
  }
  const files = entries.filter((entry) => entry.kind === "file" && RESOURCE_FILE.test(entry.name));
  const texts = await Promise.all(files.map((file) => readText(file.path)));
  const candidates: VmOptionCandidate[] = [];
  files.forEach((file, i) => {
    const text = texts[i];
    if (!text) return;
    const format = /\.properties$/i.test(file.name) ? "properties" : "yaml";
    for (const key of propertyKeys(text, format)) candidates.push({ insert: `-D${key}=`, detail: file.name });
  });
  return candidates;
}

async function loadProperties(root: string): Promise<VmOptionCandidate[]> {
  const dirs = new Set([`${root}/src/main/resources`]);
  for (const dir of useBuildPresentation.getState().modules.keys()) if (dir) dirs.add(`${dir}/src/main/resources`);
  const groups = await Promise.all([...dirs].map(readResourceDir));
  const seen = new Set<string>();
  const candidates: VmOptionCandidate[] = [];
  for (const candidate of groups.flat()) {
    if (seen.has(candidate.insert)) continue;
    seen.add(candidate.insert);
    candidates.push(candidate);
  }
  return candidates;
}

let cache: { root: string; promise: Promise<VmOptionCandidate[]> } | null = null;

/** The `-D` properties the open project's `application.properties` / `.yml` files define. */
function projectProperties(): Promise<VmOptionCandidate[]> {
  const root = useProject.getState().project?.root;
  if (!root) return Promise.resolve([]);
  if (cache?.root === root) return cache.promise;
  const promise = loadProperties(root).catch(() => []);
  cache = { root, promise };
  return promise;
}

/** The field's completion source: catalog entries plus the project's own property keys. */
export async function vmOptionsCompletion(text: string, caret: number): Promise<RunConfigFieldCompletion[]> {
  const token = vmOptionTokenAt(text, caret);
  const forProperty = token?.text.slice(0, 2).toLowerCase() === "-d";
  const extra = forProperty ? await projectProperties() : [];
  return vmOptionsSuggestions(text, caret, extra);
}
