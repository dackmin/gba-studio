import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import fsp from 'node:fs/promises';

import * as tar from 'tar';

import type { Build, ProjectConfiguration } from '../types';
import { runCommand } from './handles/build-project/utils';
import { getResourcesDir, isDev } from './utils';

const packagesShasum: Record<string, Record<string, string>> = {
  devkitPro: {
    darwin: 'c5ab6eaeba8abb5884440001e5963bc93b62cf5b7092f35bd6212df0205c8355',
    win32: '86cb8d884233d9bc80231a3e73e45aca0cf5a1b7a03d9db4e13d30b591881ef5',
    linux: '1f8eec798554ebc2430a26c627f1266937bbdc79407831be9fa32e5a1923fa71',
  },
  python: {
    darwin: '7c51858fe6efebf9534fd9001fe6bc3ee7bef34234d5ab363b6f88fb963b9aed',
    win32: '1844cf69c5604c3b1fdbb8c9a0b59d3c68bddda29cd502524d43c7530546b882',
    linux: '71b44294295b7b32370f80a1246d3a8160caf18f28a1886be1bb747ba45acc46',
  },
  make: {
    darwin: 'ec45dd28ade66d10396a3d9f39894929b902ee76106c62a24b2c6a45022840d4',
    win32: 'fcd78a4db83a869e58f46b9b9e8f176658683d98d3cb7961ff740c9ed2ec10f9',
    linux: '5c228c9babe9b1fee709bb0d844875530bf773b9e9897b360c6dd82b5c2a6cc3',
  },
};

async function getFileHash (buffer: Buffer) {
  return createHash('sha256')
    .update(buffer)
    .digest('hex');
}

export function getBuildConfiguration (
  build: Build,
): Partial<ProjectConfiguration> | undefined {
  const confName = build.configurationName || 'default';

  if (confName === 'default') {
    return { settings: build?.data?.project?.settings };
  }

  return build?.data?.project?.configurations?.find(conf =>
    conf.id === confName || conf.name === confName
  ) || { settings: build?.data?.project?.settings };
}

export function getCustomPythonPath (
  build: Build,
) {
  const buildConfig = getBuildConfiguration(build);

  const value = buildConfig?.settings?.pythonPath;

  if (value?.includes('$root/')) {
    return path.join(path.dirname(build.projectPath), value.split('$root/')[1]);
  }

  return value;
}

export function getCustomDevkitProPath (
  build: Build,
) {
  const buildConfig = getBuildConfiguration(build);

  const value = buildConfig?.settings?.devkitProPath;

  if (value?.includes('$root/')) {
    return path.join(path.dirname(build.projectPath), value.split('$root/')[1]);
  }

  return value;
}

export async function uncompressFile (filePath: string, destPath: string) {
  await fsp.mkdir(destPath, { recursive: true });
  await tar.extract({
    file: filePath,
    cwd: destPath,
  });
}

export async function downloadPackagedVendor (
  vendorName: string,
  platform: string,
  targetPath?: string
) {
  const response = await fetch(
    `https://github.com/dackmin/gba-studio/raw/refs/heads/main/public/` +
      `/vendors/${vendorName}/${platform}.tar.gz`,
  );

  if (!response.ok) {
    throw new Error(`Failed to download zip: ${response.statusText}`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  const fileHash = await getFileHash(buffer);

  if (fileHash !== packagesShasum[vendorName][platform]) {
    throw new Error(`Hash mismatch for downloaded ${vendorName} package`);
  }

  const destination = targetPath || path.join(
    getResourcesDir(),
    `./public/vendors/${vendorName}/${platform}.tar.gz`
  );

  await fsp.mkdir(path.dirname(destination), { recursive: true });
  await fsp.writeFile(destination, buffer);
}

async function checkPackagedVendor (
  vendorName: string,
  build: Build,
) {
  if (build.controller?.signal.aborted) {
    return;
  }

  build.events.onLog(`Checking ${vendorName}...`);

  const vendorPath = getVendorPath(vendorName);

  // First try to use the vendor/platform directory directly
  try {
    await fsp.access(vendorPath);
  } catch {
    // If that fails, try to use the internal zip file
    try {
      await fsp.access(vendorPath + '.tar.gz');
      build.events.onLog(`${vendorName} not setup, extracting from archive...`);
      await uncompressFile(vendorPath + '.tar.gz', vendorPath);
      build.events.onSuccess(`${vendorName} extracted successfully.`);
    } catch {
      // If that fails, try to download archive from github
      try {
        await fsp.unlink(vendorPath + '.tar.gz').catch(() => {});
        build.events.onLog(`${vendorName} package not found, downloading from GitHub...`);
        await downloadPackagedVendor(
          vendorName,
          process.platform,
          vendorPath + '.tar.gz'
        );
        build.events.onLog(`extracting ${vendorName} from downloaded archive...`);
        await uncompressFile(vendorPath + '.tar.gz', vendorPath);
      } catch (e) {
        build.events.onError(`${vendorName} not found`);
        build.events.onError((e as Error).message);
        build.controller?.abort();
        build.events.onAbort();
      }
    }
  }
}

export async function cleanVendorsCache () {
  await Promise.all(Object.keys(packagesShasum).flatMap(vendorName => {
    const vendorPath = getVendorPath(vendorName);

    return [
      fsp.rm(vendorPath, { recursive: true, force: true }),
      fsp.rm(vendorPath + '.tar.gz', { force: true }),
    ];
  }));
}

const getUserVendorsDir = () => {
  switch (process.platform) {
    case 'win32': {
      const base = process.env.LOCALAPPDATA ??
        path.join(os.homedir(), 'AppData', 'Local');

      return path.join(
        // Make doesn't like spaces in paths
        /\s/.test(base) && process.env.ProgramData
          ? process.env.ProgramData
          : base,
        'GBAStudio',
        'vendors'
      );
    }
    case 'darwin':
      return path.join(os.homedir(), '.gba-studio', 'vendors');
    default:
      return path.join(
        process.env.XDG_DATA_HOME ?? path.join(os.homedir(), '.local', 'share'),
        'GBAStudio',
        'vendors'
      );
  }
};

export function getVendorPath (vendorName: string) {
  const bundled = path.join(
    getResourcesDir(),
    `./public/vendors/${vendorName}/${process.platform}`
  );

  if (isDev() || existsSync(bundled) || existsSync(bundled + '.tar.gz')) {
    return bundled;
  }

  return path.join(getUserVendorsDir(), vendorName, process.platform);
}

export function getVendorExecutable (vendorName: string) {
  switch (vendorName) {
    case 'python':
      return path.join(getVendorPath('python'), 'bin', 'python') +
        (process.platform === 'win32' ? '.exe' : '3');
    case 'make':
      return process.platform === 'win32'
        ? path.join(getVendorPath('make'), 'usr', 'bin', 'make.exe')
        : path.join(getVendorPath('make'), 'bin', 'make');
    default:
      return '';
  }
}

async function checkPython (
  build: Build,
) {
  if (build.controller?.signal.aborted) {
    return;
  }

  const command = getCustomPythonPath(build) ||
    getVendorExecutable('python');

  const version = await runCommand(command, ['--version'], {
    cwd: path.dirname(build.projectPath),
    build,
    log: false,
  });

  build.events.onSuccess(version.trim() + ' found');
}

async function checkMake (
  build: Build,
) {
  if (build.controller?.signal.aborted) {
    return;
  }

  const version = await runCommand(getVendorExecutable('make'), ['--version'], {
    cwd: path.dirname(build.projectPath),
    build,
    log: false,
  });

  build.events.onSuccess(version.trim().split('\n')[0] + ' found');
}

async function checkDevkitPro (
  build: Build,
) {
  if (build.controller?.signal.aborted) {
    return;
  }

  const command = (getCustomDevkitProPath(build) ||
    getVendorPath('devkitPro')) + '/devkitARM/bin/arm-none-eabi-g++' +
    (process.platform === 'win32' ? '.exe' : '');

  const version = await runCommand(command, ['--version'], {
    cwd: path.dirname(build.projectPath),
    build,
    log: false,
  });

  build.events.onSuccess(version.trim().split('\n')[0] + ' found');
}

export async function checkDependencies (
  build: Build,
) {
  if (build.controller?.signal.aborted) {
    return;
  }

  build.events.onStep('Checking project dependencies...');

  const customPythonPath = getCustomPythonPath(build);

  if (!customPythonPath) {
    await checkPackagedVendor('python', build);
  } else {
    build.events.onLog('Checking Python...');
  }

  await checkPython(build);

  const customDevkitProPath = getCustomDevkitProPath(build);

  if (!customDevkitProPath) {
    await checkPackagedVendor('devkitPro', build);
  } else {
    build.events.onLog('Checking devkitPro...');
  }

  await checkDevkitPro(build);

  await checkPackagedVendor('make', build);
  await checkMake(build);
}
