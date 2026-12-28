import { EventEmitter } from 'events';
import { ServerType, AvailableVersion, ServerTypeInfo } from '../../shared/types';

interface MojangVersionManifest {
  latest: {
    release: string;
    snapshot: string;
  };
  versions: Array<{
    id: string;
    type: 'release' | 'snapshot';
    url: string;
    time: string;
    releaseTime: string;
  }>;
}

interface PaperVersionResponse {
  project: {
    id: string;
    name: string;
  };
  versions: {
    [key: string]: string[];
  };
}

interface PaperBuild {
  id: number;
  channel: string;
  downloads: Record<string, { name: string; url: string }>;
}

export class ServerVersionManager extends EventEmitter {
  private cache = new Map<string, { data: any; timestamp: number }>();
  private static readonly OLDEST_FORGE_INSTALLER_VERSION = '1.5.2';
  private readonly cacheExpiry = 15 * 60 * 1000; // 15分鐘快取

  constructor() {
    super();
    // 清除所有快取，確保使用最新代碼
    this.clearCache();
    console.log('[ServerVersionManager] 已創建新實例並清除快取');
  }

  public clearCache(): void {
    console.log('[ServerVersionManager] 清除所有快取');
    this.cache.clear();
  }

  private readonly serverTypes: ServerTypeInfo[] = [
    {
      type: 'vanilla',
      name: 'Vanilla',
      description: '官方原版 Minecraft 伺服器',
      supportsMods: false,
      supportsPlugins: false
    },
    {
      type: 'paper',
      name: 'Paper',
      description: '高性能的 Spigot 分支，支援外掛',
      supportsMods: false,
      supportsPlugins: true
    },
    {
      type: 'spigot',
      name: 'Spigot',
      description: '支援 Bukkit 外掛的伺服器',
      supportsMods: false,
      supportsPlugins: true
    },
    {
      type: 'fabric',
      name: 'Fabric',
      description: '輕量級模組載入器',
      supportsMods: true,
      supportsPlugins: false
    },
    {
      type: 'forge',
      name: 'Forge',
      description: '功能豐富的模組載入器',
      supportsMods: true,
      supportsPlugins: false
    }
  ];

  public getServerTypes(): ServerTypeInfo[] {
    return [...this.serverTypes];
  }

  public async getAvailableVersions(type: ServerType): Promise<AvailableVersion[]> {
    const cacheKey = `versions_${type}`;
    const cached = this.getCached(cacheKey);
    if (cached) {
      console.log(`[ServerVersionManager] 使用快取的 ${type} 版本數據`);
      return cached;
    }

    console.log(`[ServerVersionManager] 獲取新的 ${type} 版本數據`);
    try {
      let versions: AvailableVersion[] = [];

      switch (type) {
        case 'vanilla':
          versions = await this.getVanillaVersions();
          break;
        case 'paper':
          versions = await this.getPaperVersions();
          break;
        case 'spigot':
          versions = await this.getSpigotVersions();
          break;
        case 'fabric':
          versions = await this.getFabricVersions();
          break;
        case 'forge':
          versions = await this.getForgeVersions();
          break;
        default:
          throw new Error(`不支援的伺服器類型: ${type}`);
      }

      this.setCache(cacheKey, versions);
      return versions;
    } catch (error) {
      console.error(`獲取 ${type} 版本列表失敗:`, error);
      // 清除錯誤的快取
      this.cache.delete(cacheKey);
      throw error;
    }
  }

  public async getDownloadUrl(type: ServerType, version: string): Promise<string> {
    try {
      switch (type) {
        case 'vanilla':
          return await this.getVanillaDownloadUrl(version);
        case 'paper':
          return await this.getPaperDownloadUrl(version);
        case 'spigot':
          return await this.getSpigotDownloadUrl(version);
        case 'fabric':
          return await this.getFabricDownloadUrl(version);
        case 'forge':
          return await this.getForgeDownloadUrl(version);
        default:
          throw new Error(`不支援的伺服器類型: ${type}`);
      }
    } catch (error) {
      console.error(`獲取 ${type} ${version} 下載連結失敗:`, error);
      throw error;
    }
  }

  private async getVanillaVersions(): Promise<AvailableVersion[]> {
    const response = await fetch('https://piston-meta.mojang.com/mc/game/version_manifest.json', {
      headers: {
        'User-Agent': 'minecraft-server-manager/1.0.0 (https://github.com/yourname/minecraft-server-manager)'
      }
    });

    if (!response.ok) {
      throw new Error(`獲取 Mojang 版本清單失敗: ${response.statusText}`);
    }

    const data = await response.json() as MojangVersionManifest;
    
    return data.versions
      .filter(version => version.type === 'release')
      // 顯示所有 release 版本
      .map(version => ({
        id: version.id,
        type: version.type as 'release' | 'snapshot',
        url: version.url,
        releaseTime: version.releaseTime,
        stable: version.type === 'release'
      }));
  }

  private async getPaperVersions(): Promise<AvailableVersion[]> {
    console.log('[ServerVersionManager] 開始獲取 Paper 版本');
    
    try {
      const response = await fetch('https://fill.papermc.io/v3/projects/paper', {
        headers: {
          'User-Agent': 'minecraft-server-manager/1.0.0 (https://github.com/yourname/minecraft-server-manager)'
        }
      });

      if (!response.ok) {
        throw new Error(`獲取 Paper 版本清單失敗: ${response.statusText}`);
      }

      const data = await response.json() as PaperVersionResponse;
      console.log('[ServerVersionManager] Paper API 回應:', JSON.stringify(data, null, 2));
      console.log('[ServerVersionManager] data.versions 類型:', typeof data.versions);
      console.log('[ServerVersionManager] data.versions 是否為陣列:', Array.isArray(data.versions));
      
      // 檢查版本數據格式
      if (!data.versions || typeof data.versions !== 'object') {
        throw new Error('Paper API 回應格式不正確：缺少 versions 欄位');
      }
      
      // 將版本對象轉換為版本陣列
      const allVersions: string[] = [];
      console.log('[ServerVersionManager] 開始處理版本對象...');
      
      for (const [mcVersion, versions] of Object.entries(data.versions)) {
        console.log(`[ServerVersionManager] 處理版本群組 ${mcVersion}:`, versions);
        if (Array.isArray(versions)) {
          allVersions.push(...versions);
        } else {
          console.warn(`[ServerVersionManager] 跳過非陣列版本群組: ${mcVersion}`, versions);
        }
      }
      
      console.log('[ServerVersionManager] 所有版本:', allVersions);
      
      // 按版本號排序（新版本在前）
      const sortedVersions = allVersions
        .filter(version => /^\d+\.\d+(\.\d+)?$/.test(version)) // 只保留正式版本格式
        .sort((a, b) => this.compareVersions(b, a));

      console.log('[ServerVersionManager] 排序後版本:', sortedVersions);
      
      const result = sortedVersions.map(version => ({
        id: version,
        type: 'release' as const,
        releaseTime: new Date().toISOString(),
        stable: true
      }));
      
      console.log('[ServerVersionManager] 最終結果:', result);
      return result;
      
    } catch (error) {
      console.error('[ServerVersionManager] getPaperVersions 發生錯誤:', error);
      throw error;
    }
  }

  private async getSpigotVersions(): Promise<AvailableVersion[]> {
    const response = await this.fetchOk('https://hub.spigotmc.org/versions/', '獲取 Spigot 版本清單失敗');
    const html = await response.text();
    const versions = Array.from(html.matchAll(/href="(\d+\.\d+(?:\.\d+)?)\.json"/g), match => match[1]);
    return this.toReleaseVersions(versions);
  }

  private async getFabricVersions(): Promise<AvailableVersion[]> {
    // 獲取 Fabric Loader 支援的 Minecraft 版本
    const response = await fetch('https://meta.fabricmc.net/v2/versions/game', {
      headers: {
        'User-Agent': 'minecraft-server-manager/1.0.0 (https://github.com/yourname/minecraft-server-manager)'
      }
    });

    if (!response.ok) {
      throw new Error(`獲取 Fabric 版本清單失敗: ${response.statusText}`);
    }

    const data = await response.json() as any[];
    
    return data
      .filter((version: any) => version.stable)
      // 顯示所有穩定版本
      .map((version: any) => ({
        id: version.version,
        type: 'release' as const,
        releaseTime: version.releaseTime || new Date().toISOString(),
        stable: version.stable
      }));
  }

  private async getForgeVersions(): Promise<AvailableVersion[]> {
    const builds = await this.getForgeBuilds();
    const versions = Object.keys(builds).filter(version =>
      /^\d+\.\d+(\.\d+)?$/.test(version) &&
      this.compareVersions(version, ServerVersionManager.OLDEST_FORGE_INSTALLER_VERSION) >= 0
    );
    return this.toReleaseVersions(versions);
  }

  private async getForgeBuilds(): Promise<Record<string, string[]>> {
    const response = await this.fetchOk(
      'https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.json',
      '獲取 Forge 版本清單失敗'
    );
    return await response.json() as Record<string, string[]>;
  }

  private toReleaseVersions(versions: string[]): AvailableVersion[] {
    if (versions.length === 0) {
      throw new Error('版本清單是空的，來源格式可能已變更');
    }

    return [...versions]
      .sort((a, b) => this.compareVersions(b, a))
      .map(version => ({
        id: version,
        type: 'release' as const,
        releaseTime: new Date().toISOString(),
        stable: true
      }));
  }

  private compareVersions(a: string, b: string): number {
    const aParts = a.split('.').map(Number);
    const bParts = b.split('.').map(Number);
    return aParts[0] - bParts[0] || aParts[1] - bParts[1] || (aParts[2] || 0) - (bParts[2] || 0);
  }

  private async fetchOk(url: string, errorMessage: string): Promise<Response> {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'minecraft-server-manager/1.0.0 (https://github.com/yourname/minecraft-server-manager)'
      }
    });

    if (!response.ok) {
      throw new Error(`${errorMessage}: ${response.status} ${response.statusText}`);
    }

    return response;
  }

  private async getVanillaDownloadUrl(version: string): Promise<string> {
    const manifest = await this.getVanillaVersionManifest(version);
    return manifest.downloads?.server?.url || '';
  }

  private async getPaperDownloadUrl(version: string): Promise<string> {
    const response = await this.fetchOk(
      `https://fill.papermc.io/v3/projects/paper/versions/${version}/builds`,
      `獲取 Paper ${version} 構建列表失敗`
    );
    const builds = await response.json() as PaperBuild[];
    const build = builds.find(candidate => candidate.channel === 'STABLE') || builds[0];
    const url = build?.downloads['server:default']?.url;

    if (!url) {
      throw new Error(`找不到 Paper ${version} 的下載檔案`);
    }

    return url;
  }

  private async getSpigotDownloadUrl(version: string): Promise<string> {
    // Spigot 需要使用 BuildTools，這裡返回 BuildTools 下載連結
    return 'https://hub.spigotmc.org/jenkins/job/BuildTools/lastSuccessfulBuild/artifact/target/BuildTools.jar';
  }

  private async getFabricDownloadUrl(version: string): Promise<string> {
    // 獲取最新的 Fabric Loader 版本
    const loaderResponse = await fetch('https://meta.fabricmc.net/v2/versions/loader', {
      headers: {
        'User-Agent': 'minecraft-server-manager/1.0.0 (https://github.com/yourname/minecraft-server-manager)'
      }
    });

    if (!loaderResponse.ok) {
      throw new Error(`獲取 Fabric Loader 版本失敗: ${loaderResponse.statusText}`);
    }

    const loaders = await loaderResponse.json() as any[];
    const latestLoader = loaders[0];

    // 獲取最新的 Installer 版本
    const installerResponse = await fetch('https://meta.fabricmc.net/v2/versions/installer', {
      headers: {
        'User-Agent': 'minecraft-server-manager/1.0.0 (https://github.com/yourname/minecraft-server-manager)'
      }
    });

    if (!installerResponse.ok) {
      throw new Error(`獲取 Fabric Installer 版本失敗: ${installerResponse.statusText}`);
    }

    const installers = await installerResponse.json() as any[];
    const latestInstaller = installers[0];

    return `https://meta.fabricmc.net/v2/versions/loader/${version}/${latestLoader.version}/${latestInstaller.version}/server/jar`;
  }

  private async getForgeDownloadUrl(version: string): Promise<string> {
    const builds = await this.getForgeBuilds();
    const build = builds[version]?.at(-1);

    if (!build) {
      throw new Error(`找不到 Forge ${version} 的下載檔案`);
    }

    return `https://maven.minecraftforge.net/net/minecraftforge/forge/${build}/forge-${build}-installer.jar`;
  }

  private async getVanillaVersionManifest(version: string): Promise<any> {
    const manifestResponse = await fetch('https://piston-meta.mojang.com/mc/game/version_manifest.json', {
      headers: {
        'User-Agent': 'minecraft-server-manager/1.0.0 (https://github.com/yourname/minecraft-server-manager)'
      }
    });

    if (!manifestResponse.ok) {
      throw new Error(`獲取版本清單失敗: ${manifestResponse.statusText}`);
    }

    const manifest = await manifestResponse.json() as MojangVersionManifest;
    const versionInfo = manifest.versions.find(v => v.id === version);

    if (!versionInfo) {
      throw new Error(`找不到版本 ${version}`);
    }

    const versionResponse = await fetch(versionInfo.url, {
      headers: {
        'User-Agent': 'minecraft-server-manager/1.0.0 (https://github.com/yourname/minecraft-server-manager)'
      }
    });

    if (!versionResponse.ok) {
      throw new Error(`獲取版本資訊失敗: ${versionResponse.statusText}`);
    }

    return await versionResponse.json() as any;
  }

  private getCached(key: string): any {
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.timestamp < this.cacheExpiry) {
      return cached.data;
    }
    return null;
  }

  private setCache(key: string, data: any): void {
    this.cache.set(key, { data, timestamp: Date.now() });
  }
}