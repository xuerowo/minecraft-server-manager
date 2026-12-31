import { minimumJava } from '../version';
import type { Evidence, Finding, Rule } from './evidence';

const CLASS_VERSION_OFFSET = 44;
const SERVER_CLASS = /^(?:net\.minecraft|org\.bukkit|net\.fabricmc|io\.papermc|cpw\.mods)/;

export const formatMemory = (megabytes: number): string =>
  megabytes >= 1024 ? `${Number((megabytes / 1024).toFixed(1))} GB` : `${megabytes} MB`;

export const javaMissing: Rule = evidence => {
  const command = evidence.find(
    /'?"?java(?:\.exe)?"?'? (?:is not recognized as an internal or external command|不是內部或外部命令|不是内部或外部命令)/i,
  );
  const registry = evidence.find(
    /^Error: (?:could not find java\.dll|Could not find Java SE|could not open `.*jvm\.cfg')/i,
  );
  const path =
    evidence.texts.length <= 3
      ? evidence.find(
          /^(?:The system cannot find the path specified|系統找不到指定的路徑|系统找不到指定的路径)/,
        )
      : undefined;
  const found = command ?? registry ?? path;
  return found && { cause: 'java-missing', at: [found.index] };
};

export const notEnoughSystemMemory: Rule = evidence => {
  const found =
    evidence.find(/^Could not reserve enough space for/) ??
    evidence.find(/insufficient memory for the Java Runtime Environment to continue/) ??
    evidence.find(/OutOfMemoryError: unable to create (?:new )?native thread/);
  if (!found) return undefined;
  const detail = evidence.find(/Native memory allocation \(\w+\) failed/);
  return {
    cause: 'not-enough-system-memory',
    params: { memory: formatMemory(evidence.input.memoryMb) },
    at: [found.index, ...(detail ? [detail.index] : [])],
  };
};

const ARGUMENT_ERRORS: [RegExp, string?][] = [
  [/^Unrecognized VM option '(.+?)'/],
  [/^Improperly specified VM option '(.+?)'/],
  [/^Error: VM option '(.+?)' is experimental/],
  [/^Unrecognized option: (\S+)/],
  [/^Invalid (?:initial|maximum) heap size: (\S+)/],
  [/^Initial heap size set to a larger value than the maximum heap size/, '-Xms'],
  [/^(?:Too small maximum heap|GC triggered before VM initialization completed)/, '-Xmx'],
  [/^(?:Multiple garbage collectors selected|Conflicting collector combinations)/, '-XX:+Use…GC'],
];

const MAIN_CLASS_MISSING =
  /(?:Could not find or load main class|找不到或無法載入主要類別|找不到或无法加载主类) (\S+)/;

export const javaArgumentsInvalid: Rule = evidence => {
  for (const [pattern, fallback] of ARGUMENT_ERRORS) {
    const found = evidence.find(pattern);
    if (found)
      return {
        cause: 'java-args-invalid',
        params: { argument: fallback ?? found.groups[0] ?? '' },
        at: [found.index],
      };
  }
  const mainClass = evidence.find(MAIN_CLASS_MISSING);
  const name = mainClass?.groups[0] ?? '';
  return mainClass && !SERVER_CLASS.test(name)
    ? { cause: 'java-args-invalid', params: { argument: name }, at: [mainClass.index] }
    : undefined;
};

const corrupt = (index: number, file = 'server.jar'): Finding => ({
  cause: 'jar-corrupt',
  params: { file },
  at: [index],
});

const DAMAGED_MOD =
  /(?:Error analyzing \[|Failed to open file system from path |Error reading \S+ file for mod at ).*[\\/]((?:mods|plugins)[\\/][^\\/\]:]+\.jar)/;

const UNPACKING =
  /^\s*at (?:net\.minecraft\.bundler\.Main\.(?:extract|read)|io\.papermc\.paperclip\.(?!Paperclip\.(?:lambda\$)?main))/;

export const jarCorrupt: Rule = evidence => {
  const launcher = evidence.find(
    /^Error: (?:Invalid or corrupt|Unable to access) jarfile (.+?)$|no main manifest attribute, in (.+?)$|^(.+?\.jar) ?中(?:沒有|没有)主/,
  );
  if (launcher) return corrupt(launcher.index, launcher.groups.find(Boolean));
  const mainClass = evidence.find(MAIN_CLASS_MISSING);
  if (mainClass && SERVER_CLASS.test(mainClass.groups[0] ?? '')) return corrupt(mainClass.index);
  const mod = evidence.find(DAMAGED_MOD);
  if (mod) return corrupt(mod.index, mod.groups[0]?.replace('\\', '/'));
  const archive = evidence
    .all(/java\.util\.zip\.(?:ZipException|DataFormatException)/)
    .find(({ index }) => evidence.traceOf(index).some(frame => UNPACKING.test(frame)));
  if (archive) return corrupt(archive.index);
  const hash = evidence.find(/Hash check failed for (?:downloaded|extracted) file (\S+)?/);
  if (hash) return corrupt(hash.index);
  const modList = evidence.find(
    /UnionFileSystem\$UncheckedIOException: java\.util\.zip\.ZipException/,
  );
  return modList && corrupt(modList.index, 'mods/*.jar');
};

const requiredJava = (evidence: Evidence, stated: number): number =>
  Math.max(stated, evidence.input.version ? minimumJava(evidence.input.version) : 0);

const tooOld = (evidence: Evidence, index: number, stated: number, current?: number): Finding => ({
  cause: 'java-too-old',
  params: {
    required: requiredJava(evidence, stated),
    ...(current === undefined ? {} : { current }),
  },
  at: [index],
});

export const javaTooOld: Rule = evidence => {
  const paper = evidence.find(/requires running the server with Java (\d+)/);
  if (paper) return tooOld(evidence, paper.index, Number(paper.groups[0]));
  const classes = evidence.find(
    /UnsupportedClassVersionError.*class file version (\d+).*up to (\d+)/,
  );
  if (classes)
    return tooOld(
      evidence,
      classes.index,
      Number(classes.groups[0]) - CLASS_VERSION_OFFSET,
      Number(classes.groups[1]) - CLASS_VERSION_OFFSET,
    );
  const legacy = evidence.find(/Unsupported major\.minor version (\d+)/);
  return legacy && tooOld(evidence, legacy.index, Number(legacy.groups[0]) - CLASS_VERSION_OFFSET);
};

export const javaTooNew: Rule = (evidence): Finding | undefined => {
  const paper = evidence.find(
    /Unsupported Java detected \((\d+)\S*\)\. Only up to Java (\d+) is supported/,
  );
  if (paper)
    return {
      cause: 'java-too-new',
      params: {
        required: Number(paper.groups[1]),
        current: Number(paper.groups[0]) - CLASS_VERSION_OFFSET,
      },
      at: [paper.index],
    };
  const forge = evidence.find(
    /AppClassLoader cannot be cast to class java\.net\.URLClassLoader|IllegalAccessError: class cpw\.mods\.modlauncher\.\S+ .*cannot access class sun\.security/,
  );
  if (forge) return { cause: 'java-too-new', params: { required: 8 }, at: [forge.index] };
  const { version } = evidence.input;
  const bytecode = evidence.find(/Unsupported class file major version (\d+)/);
  return bytecode && version
    ? {
        cause: 'java-too-new',
        params: {
          required: minimumJava(version),
          current: Number(bytecode.groups[0]) - CLASS_VERSION_OFFSET,
        },
        at: [bytecode.index],
      }
    : undefined;
};
