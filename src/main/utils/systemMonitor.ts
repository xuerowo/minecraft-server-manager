import * as os from 'os';

interface SystemUsage {
  cpuUsage: number;
  memoryUsage: number;
  totalMemory: number;
  freeMemory: number;
  usedMemory: number;
  uptime: number;
  formatted: {
    cpuUsage: string;
    memoryUsage: string;
    totalMemory: string;
    usedMemory: string;
    freeMemory: string;
    uptime: string;
  };
}

export class SystemMonitor {
  private previousCpuTimes = this.readCpuTimes();

  getSystemUsage(): SystemUsage {
    const totalMemory = os.totalmem();
    const freeMemory = os.freemem();
    const usedMemory = totalMemory - freeMemory;
    const memoryUsage = Math.round((usedMemory / totalMemory) * 10000) / 100;
    const cpuUsage = this.getCpuUsage();
    const uptime = os.uptime();

    return {
      cpuUsage,
      memoryUsage,
      totalMemory,
      freeMemory,
      usedMemory,
      uptime,
      formatted: {
        cpuUsage: `${cpuUsage}%`,
        memoryUsage: `${memoryUsage}%`,
        totalMemory: this.formatBytes(totalMemory),
        usedMemory: this.formatBytes(usedMemory),
        freeMemory: this.formatBytes(freeMemory),
        uptime: this.formatUptime(uptime)
      }
    };
  }

  private getCpuUsage(): number {
    const current = this.readCpuTimes();
    const total = current.total - this.previousCpuTimes.total;
    const idle = current.idle - this.previousCpuTimes.idle;
    this.previousCpuTimes = current;
    return total > 0 ? Math.round((1 - idle / total) * 10000) / 100 : 0;
  }

  private readCpuTimes(): { idle: number; total: number } {
    return os.cpus().reduce(
      (sum, { times }) => ({
        idle: sum.idle + times.idle,
        total: sum.total + times.user + times.nice + times.sys + times.idle + times.irq
      }),
      { idle: 0, total: 0 }
    );
  }

  formatBytes(bytes: number): string {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let size = bytes;
    let unitIndex = 0;
    
    while (size >= 1024 && unitIndex < units.length - 1) {
      size /= 1024;
      unitIndex++;
    }
    
    return `${Math.round(size * 100) / 100} ${units[unitIndex]}`;
  }

  formatUptime(seconds: number): string {
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    
    if (days > 0) {
      return `${days}d ${hours}h ${minutes}m`;
    } else if (hours > 0) {
      return `${hours}h ${minutes}m`;
    } else {
      return `${minutes}m`;
    }
  }
}