import { AppError } from '@shared/errors';
import type { ModPlan } from '@shared/types';
import { mapLimit } from './concurrency';
import { LOADERS, type ModServerKind, type ModsContext } from './context';
import {
  DISABLED_SUFFIX,
  identify,
  publishedAs,
  scanMods,
  type Published,
  type ScannedMod,
} from './installed';
import {
  fetchCompatibleVersions,
  fetchProjects,
  fetchVersions,
  isUpdate,
  jarOf,
  pickVersion,
  supports,
  type ModrinthProject,
  type ModrinthVersion,
} from './modrinth';

const FABRIC_API = 'P7dR8mSH';

export interface PlannedFile {
  projectId: string;
  versionId: string;
  title: string;
  version: string;
  file: string;
  size: number;
  dependency: boolean;
  clientNeeded: boolean;
  url: string;
  sha512: string;
  replaces?: string;
}

export interface PlanBlocker {
  title: string;
  reason: 'no-version' | 'client-only' | 'incompatible';
  with?: string;
}

export interface InstallPlan extends ModPlan {
  install: PlannedFile[];
  blockers: PlanBlocker[];
  alreadyInstalled: string[];
}

interface Wanted {
  projectId: string;
  pinned?: ModrinthVersion;
  neededBy?: Published;
}

export interface Chosen extends Published {
  dependency: boolean;
}

export interface Resolution {
  chosen: Map<string, Chosen>;
  blockers: PlanBlocker[];
}

type Target = Pick<ModsContext, 'kind' | 'version'>;

const dependenciesOf = (version: ModrinthVersion, type: string) =>
  version.dependencies.filter(entry => entry.dependency_type === type);

const requiredBy = async (chosen: readonly Chosen[], signal?: AbortSignal): Promise<Wanted[]> => {
  const required = chosen.flatMap(neededBy =>
    dependenciesOf(neededBy.version, 'required').map(entry => ({ ...entry, neededBy })),
  );
  const pins = await fetchVersions(
    required.flatMap(entry => entry.version_id ?? []),
    signal,
  );
  return required.flatMap(({ project_id, version_id, neededBy }) => {
    const pinned = pins.find(version => version.id === version_id);
    const projectId = project_id ?? pinned?.project_id;
    return projectId ? [{ projectId, neededBy, ...(pinned ? { pinned } : {}) }] : [];
  });
};

const runsOn = (project: ModrinthProject, kind: ModServerKind): boolean =>
  project.loaders.some(loader => LOADERS[kind].includes(loader));

const isForOtherPlatform = (
  project: ModrinthProject,
  { version }: Published,
  kind: ModServerKind,
): boolean =>
  project.server_side === 'unsupported' ||
  version.loaders.some(
    loader => !LOADERS[kind].includes(loader) && project.loaders.includes(loader),
  );

const chooseVersion = async (
  { projectId, pinned }: Wanted,
  { kind, version }: Target,
  signal?: AbortSignal,
): Promise<ModrinthVersion | undefined> =>
  pinned && supports(pinned, kind, version) && jarOf(pinned)
    ? pinned
    : pickVersion(await fetchCompatibleVersions(projectId, kind, version, signal), kind);

export const resolveProjects = async (
  target: Target,
  requested: readonly string[],
  present: ReadonlySet<string>,
  signal?: AbortSignal,
  standalone: ReadonlySet<string> = new Set(),
): Promise<Resolution> => {
  const chosen = new Map<string, Chosen>();
  const blockers: PlanBlocker[] = [];
  const visited = new Set(present);
  const claim = (wanted: Wanted): boolean => {
    if (visited.has(wanted.projectId)) return false;
    visited.add(wanted.projectId);
    return true;
  };

  let wave = requested.map((projectId): Wanted => ({ projectId })).filter(claim);
  while (wave.length > 0) {
    const projects = await fetchProjects(
      wave.map(({ projectId }) => projectId),
      signal,
    );
    const added = await mapLimit(wave, 6, async (wanted): Promise<Chosen | undefined> => {
      const { projectId, neededBy } = wanted;
      const project = projects.find(({ id }) => id === projectId);
      const runs = project !== undefined && runsOn(project, target.kind);
      if (project && !runs && neededBy && isForOtherPlatform(project, neededBy, target.kind))
        return undefined;
      const version = runs ? await chooseVersion(wanted, target, signal) : undefined;
      if (!project || !version) {
        blockers.push({
          title: project?.title ?? projectId,
          reason: 'no-version',
          ...(neededBy ? { with: neededBy.project.title } : {}),
        });
        return undefined;
      }
      return { project, version, dependency: neededBy !== undefined };
    });
    const resolved = added.filter(entry => entry !== undefined);
    for (const entry of resolved) chosen.set(entry.project.id, entry);
    const enabled = resolved.filter(({ project }) => !standalone.has(project.id));
    wave = (await requiredBy(enabled, signal)).filter(claim);
  }
  return { chosen, blockers };
};

export const addFabricApi = async (
  target: Target,
  chosen: Map<string, Chosen>,
  present: ReadonlySet<string>,
  signal?: AbortSignal,
): Promise<void> => {
  if (chosen.size === 0 || chosen.has(FABRIC_API) || present.has(FABRIC_API)) return;
  const [[project], version] = await Promise.all([
    fetchProjects([FABRIC_API], signal),
    chooseVersion({ projectId: FABRIC_API }, target, signal),
  ]);
  if (project && version) chosen.set(project.id, { project, version, dependency: true });
};

const findIncompatible = (
  chosen: readonly Published[],
  installed: readonly Published[],
): PlanBlocker[] => {
  const clashes = (from: Published, to: Published): boolean =>
    dependenciesOf(from.version, 'incompatible').some(entry =>
      entry.version_id ? entry.version_id === to.version.id : entry.project_id === to.project.id,
    );
  return chosen.flatMap((entry, index) =>
    [...installed, ...chosen.slice(index + 1)]
      .filter(other => clashes(entry, other) || clashes(other, entry))
      .map(other => ({
        title: entry.project.title,
        reason: 'incompatible' as const,
        with: other.project.title,
      })),
  );
};

const clientNeededProjects = (
  chosen: ReadonlyMap<string, Chosen>,
  kind: ModServerKind,
): Set<string> => {
  const needed = new Set<string>();
  const visit = ({ project, version }: Chosen): void => {
    if (needed.has(project.id)) return;
    needed.add(project.id);
    if (kind !== 'fabric') return;
    for (const { project_id } of dependenciesOf(version, 'required')) {
      const next = chosen.get(project_id ?? '');
      if (next && next.project.client_side !== 'unsupported') visit(next);
    }
  };
  [...chosen.values()].filter(entry => entry.project.client_side === 'required').forEach(visit);
  return needed;
};

const buildPlan = (
  { kind }: Target,
  { chosen, blockers }: Resolution,
  installed: readonly ScannedMod[],
  replacing: ReadonlyMap<string, string>,
  alreadyInstalled: string[],
): InstallPlan => {
  const remaining = installed
    .filter(mod => mod.enabled && ![...replacing.values()].includes(mod.file))
    .flatMap(mod => publishedAs(mod) ?? []);
  const allBlockers = [...blockers, ...findIncompatible([...chosen.values()], remaining)];
  const clientNeeded = clientNeededProjects(chosen, kind);
  const install = [...chosen.values()].flatMap(({ project, version, dependency }) => {
    const jar = jarOf(version);
    if (!jar) return [];
    const replaces = replacing.get(project.id);
    return [
      {
        projectId: project.id,
        versionId: version.id,
        title: project.title,
        version: version.version_number,
        file: jar.filename,
        size: jar.size,
        dependency,
        clientNeeded: clientNeeded.has(project.id),
        url: jar.url,
        sha512: jar.hashes.sha512,
        ...(replaces ? { replaces } : {}),
      },
    ];
  });
  return {
    install,
    blockers: allBlockers,
    conflicts: [...new Set(allBlockers.map(({ title }) => title))],
    alreadyInstalled,
  };
};

const projectFiles = (mods: readonly ScannedMod[], enabled: boolean): Map<string, ScannedMod> =>
  new Map(
    mods.flatMap(mod => {
      const source = publishedAs(mod);
      return source && mod.enabled === enabled ? [[source.project.id, mod] as const] : [];
    }),
  );

const findRequested = async (
  projectIds: readonly string[],
  signal?: AbortSignal,
): Promise<ModrinthProject[]> => {
  const projects = await fetchProjects(projectIds, signal);
  return projectIds.map(wanted => {
    const project = projects.find(({ id, slug }) => id === wanted || slug === wanted);
    if (!project) throw new AppError('mod-not-found', { name: wanted });
    return project;
  });
};

export const planInstall = async (
  context: ModsContext,
  projectIds: readonly string[],
  { signal }: { signal?: AbortSignal } = {},
): Promise<InstallPlan> => {
  const installed = await scanMods(context);
  const [requested] = await Promise.all([
    findRequested(projectIds, signal),
    identify(installed, signal),
  ]);
  const active = projectFiles(installed, true);
  const disabled = projectFiles(installed, false);
  const present = new Set(active.keys());
  const isClientOnly = (project: ModrinthProject): boolean =>
    context.kind === 'fabric' && project.server_side === 'unsupported';

  const resolution = await resolveProjects(
    context,
    requested.filter(project => !isClientOnly(project)).map(({ id }) => id),
    present,
    signal,
  );
  resolution.blockers.push(
    ...requested
      .filter(isClientOnly)
      .map(({ title }) => ({ title, reason: 'client-only' as const })),
  );
  if (context.kind === 'fabric') await addFabricApi(context, resolution.chosen, present, signal);

  const replacing = new Map(
    [...resolution.chosen.keys()].flatMap(id => {
      const file = disabled.get(id)?.file;
      return file ? [[id, file] as const] : [];
    }),
  );
  const alreadyInstalled = requested.filter(({ id }) => present.has(id)).map(({ title }) => title);
  return buildPlan(context, resolution, installed, replacing, alreadyInstalled);
};

export const planUpdates = async (
  context: ModsContext,
  files: readonly string[],
  { signal }: { signal?: AbortSignal } = {},
): Promise<InstallPlan> => {
  const installed = await scanMods(context);
  await identify(installed, signal);
  const targets = new Map<string, { mod: ScannedMod; source: Published }>();
  for (const file of files) {
    const mod = installed.find(entry => entry.file === file);
    const source = mod && publishedAs(mod);
    if (!source) throw new AppError('mod-not-found', { name: file });
    targets.set(source.project.id, { mod, source });
  }
  const disabled = projectFiles(installed, false);
  const present = new Set([...projectFiles(installed, true).keys()].filter(id => !targets.has(id)));
  const staysDisabled = new Set(
    [...targets].filter(([, { mod }]) => !mod.enabled).map(([id]) => id),
  );
  const resolution = await resolveProjects(
    context,
    [...targets.keys()],
    present,
    signal,
    staysDisabled,
  );
  const replacing = new Map(
    [...resolution.chosen.keys()].flatMap(id => {
      const file = targets.has(id) ? undefined : disabled.get(id)?.file;
      return file ? [[id, file] as const] : [];
    }),
  );
  for (const [id, { mod, source }] of targets) {
    const choice = resolution.chosen.get(id);
    if (!choice) continue;
    if (isUpdate(source.version, choice.version, context.kind, context.version))
      replacing.set(id, mod.file);
    else resolution.chosen.delete(id);
  }
  const plan = buildPlan(context, resolution, installed, replacing, []);
  return {
    ...plan,
    install: plan.install.map(item =>
      staysDisabled.has(item.projectId)
        ? { ...item, file: `${item.file}${DISABLED_SUFFIX}` }
        : item,
    ),
  };
};
