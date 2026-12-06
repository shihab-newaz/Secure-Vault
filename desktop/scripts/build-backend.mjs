// Compiles the Go backend into desktop/build/bin/<os>-<arch>/, where <os> and <arch>
// use electron-builder's names (mac|win|linux, x64|arm64). electron-builder.yml picks
// the matching folder with ${os}-${arch}, so a per-arch package can never ship the
// wrong sidecar.
//
//   node scripts/build-backend.mjs                     # current OS and CPU
//   node scripts/build-backend.mjs --os mac --arch x64,arm64
//
// The legacy GOOS/GOARCH environment variables still override the default target.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url));
const backendDir = join(here, '..', '..', 'backend');
const binRoot = join(here, '..', 'build', 'bin');

// electron-builder name -> Go name
const goOs = { mac: 'darwin', win: 'windows', linux: 'linux' };
const goArch = { x64: 'amd64', arm64: 'arm64' };
const fromNodeOs = { darwin: 'mac', win32: 'win', linux: 'linux' };
const fromGoOs = { darwin: 'mac', windows: 'win', linux: 'linux' };
const fromGoArch = { amd64: 'x64', arm64: 'arm64' };

const { values } = parseArgs({
  options: { os: { type: 'string' }, arch: { type: 'string' } },
});

const os =
  values.os ||
  (process.env.GOOS && fromGoOs[process.env.GOOS]) ||
  fromNodeOs[process.env.npm_config_platform || process.platform];
const archs = values.arch
  ? values.arch.split(',').map((a) => a.trim())
  : [(process.env.GOARCH && fromGoArch[process.env.GOARCH]) || process.env.npm_config_arch || process.arch];

for (const arch of archs) {
  if (!goOs[os] || !goArch[arch]) {
    console.error(`Unsupported target ${os}/${arch}. Use --os mac|win|linux --arch x64|arm64.`);
    process.exit(1);
  }
  const outDir = join(binRoot, `${os}-${arch}`);
  const binary = join(outDir, os === 'win' ? 'securevault-server.exe' : 'securevault-server');
  mkdirSync(outDir, { recursive: true });

  console.log(`Building backend for ${goOs[os]}/${goArch[arch]} -> ${binary}`);
  execFileSync('go', ['build', '-trimpath', '-ldflags=-s -w', '-o', binary, './cmd/server'], {
    cwd: backendDir,
    stdio: 'inherit',
    // modernc.org/sqlite is pure Go, so CGO stays off and cross-compiling works.
    env: { ...process.env, GOOS: goOs[os], GOARCH: goArch[arch], CGO_ENABLED: '0' },
  });
}
