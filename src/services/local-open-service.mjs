import { spawn } from 'node:child_process';
import path from 'node:path';

export function openLocalTarget(target, mode = 'file', {
  spawnProcess = spawn,
  platform = process.platform,
  baseEnv = process.env,
} = {}) {
  return new Promise((resolve, reject) => {
    if (typeof target !== 'string' || !target || /["\r\n\0]/.test(target)) {
      reject(new Error('目标路径包含非法字符。'));
      return;
    }

    let command;
    let args;
    let env = baseEnv;
    const spawnOptions = { detached: true, stdio: 'ignore', windowsHide: true };

    if (platform === 'win32') {
      if (mode === 'folder') {
        command = 'explorer.exe';
        args = [`/select,"${target}"`];
        spawnOptions.windowsVerbatimArguments = true;
      } else {
        command = 'powershell.exe';
        args = ['-NoProfile', '-NonInteractive', '-Command', 'Invoke-Item -LiteralPath $env:LILY_OPEN_TARGET'];
        env = { ...baseEnv, LILY_OPEN_TARGET: target };
      }
    } else if (platform === 'darwin') {
      command = 'open';
      args = mode === 'folder' ? ['-R', target] : [target];
    } else {
      command = 'xdg-open';
      args = [mode === 'folder' ? path.dirname(target) : target];
    }
    spawnOptions.env = env;

    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };

    try {
      const child = spawnProcess(command, args, spawnOptions);
      child.once('error', (error) => finish(reject, error));
      child.once('spawn', () => {
        if (typeof child.unref === 'function') child.unref();
        finish(resolve);
      });
    } catch (error) {
      finish(reject, error);
    }
  });
}
