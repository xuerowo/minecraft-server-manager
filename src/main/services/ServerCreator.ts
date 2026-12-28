import { EventEmitter } from 'events';
import { createWriteStream, promises as fs } from 'fs';
import { spawn } from 'child_process';
import { join } from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import type { ReadableStream } from 'stream/web';
import { ServerCreationConfig, CreationProgress, ServerType } from '../../shared/types';
import { ServerVersionManager } from './ServerVersionManager';
import { getJavaExecutable, killProcessTree } from '../utils/platform';

export const SERVER_READY_PATTERN = /Done \([^)]*\)!/;
export const STARTUP_OUTPUT_TAIL_LENGTH = 8000;

export class ServerCreator extends EventEmitter {
  private static readonly FIRST_RUN_TIMEOUT_MS = 5 * 60 * 1000;
  private static readonly STOP_TIMEOUT_MS = 60 * 1000;
  private versionManager: ServerVersionManager;
  private static readonly ABORT_TIMEOUT_MS = 10 * 1000;
  private activeCreation: { path: string; abortController: AbortController; settled: Promise<unknown> } | null = null;

  constructor() {
    super();
    this.versionManager = new ServerVersionManager();
  }

  public async createServer(config: ServerCreationConfig, serverBasePath: string): Promise<void> {
    if (this.activeCreation) {
      throw new Error('已有伺服器正在建立中，請等待完成後再試');
    }

    const path = join(serverBasePath, `${config.version}-${config.name}`);
    const abortController = new AbortController();
    const creation = this.runCreation(config, serverBasePath, path, abortController.signal);
    this.activeCreation = { path, abortController, settled: creation.catch(() => undefined) };

    try {
      await creation;
    } finally {
      this.activeCreation = null;
    }

    this.emitProgress('completed', 100, '伺服器創建完成！');
    this.emit('serverCreated', { config, path });
  }

  public isCreating(): boolean {
    return this.activeCreation !== null;
  }

  public isCreatingAt(path: string): boolean {
    return this.activeCreation?.path === path;
  }

  public async abort(): Promise<void> {
    if (!this.activeCreation) return;

    this.activeCreation.abortController.abort(new Error('應用程式正在關閉，已取消建立伺服器'));
    await Promise.race([
      this.activeCreation.settled,
      new Promise(resolve => setTimeout(resolve, ServerCreator.ABORT_TIMEOUT_MS))
    ]);
    this.activeCreation = null;
  }

  private async runCreation(
    config: ServerCreationConfig,
    serverBasePath: string,
    serverPath: string,
    signal: AbortSignal
  ): Promise<void> {
    let directoryCreated = false;

    try {
      this.emitProgress('downloading', 0, '開始建立伺服器...');

      await fs.mkdir(serverBasePath, { recursive: true });
      await this.createServerDirectory(serverPath);
      directoryCreated = true;

      // 下載伺服器檔案
      await this.downloadServerJar(config.type, config.version, serverPath, signal);

      // 先接受 EULA（建立 eula.txt）
      await this.acceptEULA(serverPath);

      await fs.writeFile(join(serverPath, 'server.properties'), `server-port=${config.port}\n`);

      // 讓 server.jar 在首次運行時自動生成配置檔案
      await this.generateServerConfig(serverPath, config.type, signal);

      // 生成啟動腳本（可選）
      if (config.type !== 'spigot') { // Spigot 需要額外處理
        await this.generateStartScript(config, serverPath);
      }

    } catch (error) {
      let failure = error instanceof Error ? error : new Error(String(error));
      if (directoryCreated) {
        try {
          await fs.rm(serverPath, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
        } catch (cleanupError) {
          console.error('清理未完成的伺服器目錄失敗:', cleanupError);
          failure = new Error(`${failure.message}\n未完成的目錄無法自動清除，請手動刪除: ${serverPath}`);
        }
      }
      this.emitProgress('error', 0, '創建伺服器時發生錯誤', failure.message);
      throw failure;
    }
  }

  private async createServerDirectory(serverPath: string): Promise<void> {
    try {
      await fs.mkdir(serverPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new Error(`伺服器目錄已存在: ${serverPath}`);
      }
      throw error;
    }
  }

  private async downloadServerJar(type: ServerType, version: string, serverPath: string, signal: AbortSignal): Promise<void> {
    this.emitProgress('downloading', 10, `正在獲取 ${type} ${version} 的下載連結...`);

    try {
      const downloadUrl = await this.versionManager.getDownloadUrl(type, version);
      
      this.emitProgress('downloading', 20, `正在下載 ${type} 伺服器檔案...`);

      let jarFileName = 'server.jar';
      if (type === 'spigot') {
        jarFileName = 'BuildTools.jar';
      } else if (type === 'forge') {
        jarFileName = 'forge-installer.jar';
      }

      const jarPath = join(serverPath, jarFileName);
      
      // 下載檔案
      const response = await fetch(downloadUrl, {
        signal,
        headers: {
          'User-Agent': 'minecraft-server-manager/1.0.0 (https://github.com/yourname/minecraft-server-manager)'
        }
      });

      if (!response.ok || !response.body) {
        throw new Error(`下載失敗: ${response.statusText}`);
      }

      const totalSize = parseInt(response.headers.get('content-length') || '0');
      let downloadedSize = 0;

      const body = Readable.fromWeb(response.body as ReadableStream<Uint8Array>);
      body.on('data', (chunk: Uint8Array) => {
        downloadedSize += chunk.length;
        const progress = totalSize > 0 ? Math.round((downloadedSize / totalSize) * 60) + 20 : 50;
        this.emitProgress('downloading', progress, `正在下載... ${this.formatBytes(downloadedSize)}/${this.formatBytes(totalSize)}`);
      });
      await pipeline(body, createWriteStream(jarPath), { signal });

      this.emitProgress('downloading', 80, '下載完成');

      // 處理特殊類型的伺服器
      if (type === 'spigot') {
        await this.buildSpigotServer(serverPath, version);
      } else if (type === 'forge') {
        await this.installForgeServer(serverPath, version);
      }

    } catch (error) {
      throw new Error(`下載 ${type} 伺服器失敗: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async buildSpigotServer(serverPath: string, version: string): Promise<void> {
    this.emitProgress('configuring', 85, '正在構建 Spigot 伺服器...');
    
    // 注意：實際構建 Spigot 需要運行 BuildTools.jar
    // 這是一個耗時的過程，這裡只做示例
    await fs.writeFile(
      join(serverPath, 'spigot-build-instructions.txt'),
      `請手動運行以下命令來構建 Spigot 伺服器：
java -jar BuildTools.jar --rev ${version}

構建完成後，生成的 spigot-${version}.jar 檔案就是伺服器檔案。`
    );
  }

  private async installForgeServer(serverPath: string, version: string): Promise<void> {
    this.emitProgress('configuring', 85, '正在配置 Forge 伺服器...');
    
    // 注意：實際安裝 Forge 需要運行 forge-installer.jar
    // 這裡只做示例
    await fs.writeFile(
      join(serverPath, 'forge-install-instructions.txt'),
      `請手動運行以下命令來安裝 Forge 伺服器：
java -jar forge-installer.jar --installServer

安裝完成後會生成相應的伺服器啟動檔案。`
    );
  }


  private async acceptEULA(serverPath: string): Promise<void> {
    this.emitProgress('configuring', 95, '正在接受 EULA...');

    const eulaContent = [
      '# By changing the setting below to TRUE you are indicating your agreement to our EULA (https://account.mojang.com/documents/minecraft_eula)',
      `# ${new Date().toISOString()}`,
      'eula=true'
    ];

    await fs.writeFile(join(serverPath, 'eula.txt'), eulaContent.join('\n'));
  }

  private async generateStartScript(config: ServerCreationConfig, serverPath: string): Promise<void> {
    // Windows 批次檔案
    const batContent = [
      '@echo off',
      'title Minecraft Server',
      `java ${config.javaArgs?.join(' ') || ''} -Xms${config.minMemory} -Xmx${config.maxMemory} -jar server.jar nogui`,
      'pause'
    ];

    await fs.writeFile(join(serverPath, 'start.bat'), batContent.join('\r\n'));

    // Unix shell 腳本
    const shContent = [
      '#!/bin/bash',
      '# Minecraft Server Start Script',
      '',
      `java ${config.javaArgs?.join(' ') || ''} -Xms${config.minMemory} -Xmx${config.maxMemory} -jar server.jar nogui`,
      ''
    ];

    await fs.writeFile(join(serverPath, 'start.sh'), shContent.join('\n'));
    
    // 為 shell 腳本添加執行權限 (在 Unix 系統上)
    try {
      await fs.chmod(join(serverPath, 'start.sh'), 0o755);
    } catch (error) {
      // 在 Windows 上會失敗，忽略錯誤
    }
  }

  private emitProgress(step: CreationProgress['step'], progress: number, message: string, error?: string): void {
    const progressData: CreationProgress = {
      step,
      progress,
      message,
      error
    };
    
    this.emit('progress', progressData);
  }

  private async generateServerConfig(serverPath: string, serverType: ServerType, signal: AbortSignal): Promise<void> {
    // 對於特殊類型的伺服器（Spigot、Forge），跳過自動配置生成
    if (serverType === 'spigot' || serverType === 'forge') {
      this.emitProgress('configuring', 85, `${serverType} 伺服器需要手動配置，跳過自動生成`);
      return;
    }

    this.emitProgress('configuring', 85, '首次運行伺服器以生成所有配置檔案...');

    signal.throwIfAborted();

    await new Promise<void>((resolve, reject) => {
      const server = spawn(getJavaExecutable(), ['-Xms512M', '-Xmx1G', '-jar', 'server.jar', 'nogui'], {
        cwd: serverPath,
        stdio: ['pipe', 'pipe', 'pipe']
      });

      let output = '';
      let ready = false;
      let timedOut = false;
      let stopTimer: NodeJS.Timeout | undefined;

      const handleAbort = () => killProcessTree(server);
      signal.addEventListener('abort', handleAbort);

      const cleanup = () => {
        clearTimeout(startupTimer);
        clearTimeout(stopTimer);
        signal.removeEventListener('abort', handleAbort);
      };

      const startupTimer = setTimeout(() => {
        timedOut = true;
        killProcessTree(server);
      }, ServerCreator.FIRST_RUN_TIMEOUT_MS);

      const handleOutput = (data: Buffer) => {
        output = (output + data.toString()).slice(-STARTUP_OUTPUT_TAIL_LENGTH);

        if (!ready && SERVER_READY_PATTERN.test(output)) {
          ready = true;
          clearTimeout(startupTimer);
          this.emitProgress('configuring', 88, '所有配置檔案生成完成，正在停止伺服器...');
          server.stdin.write('stop\n');
          stopTimer = setTimeout(() => killProcessTree(server), ServerCreator.STOP_TIMEOUT_MS);
        }
      };

      server.stdout.on('data', handleOutput);
      server.stderr.on('data', handleOutput);
      server.stdin.on('error', error => console.error('傳送停止指令失敗:', error));

      server.on('error', error => {
        cleanup();
        reject(new Error(`啟動伺服器失敗，請確認已安裝 Java: ${error.message}`));
      });

      server.on('close', code => {
        cleanup();

        if (signal.aborted) {
          reject(signal.reason);
          return;
        }

        if (ready && code === 0) {
          this.emitProgress('configuring', 90, '所有配置檔案生成完成');
          resolve();
          return;
        }

        console.error('伺服器首次啟動失敗:', output);
        const unsupportedJava = /UnsupportedClassVersionError|requires (?:running the server with )?Java/i.test(output);
        let reason = `伺服器異常退出，代碼: ${code}`;
        if (timedOut) {
          reason = '生成配置檔案超時';
        } else if (unsupportedJava) {
          reason = '目前的 Java 版本不支援此伺服器版本，請安裝較新的 Java';
        } else if (/FAILED TO BIND TO PORT/i.test(output)) {
          reason = '連接埠已被其他程式占用，請改用其他連接埠';
        }
        reject(new Error(`${reason}\n${output.trim().split('\n').slice(-5).join('\n')}`));
      });
    });
  }

  private formatBytes(bytes: number): string {
    if (bytes === 0) return '0 B';

    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));

    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }
}