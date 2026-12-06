// Compiles the Go backend into desktop/build/bin for the platform being packaged.
// Override the target with GOOS/GOARCH (or npm_config_platform/arch) when cross-building.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const backendDir = join(here, '..', '..', 'backend');
const outDir = join(here, '..', 'build', 'bin');

const osMap = { win32: 'windows', darwin: 'darwin', linux: 'linux' };
const archMap = { x64: 'amd64', arm64: 'arm64' };

const goos = process.env.GOOS || osMap[process.env.npm_config_platform || process.platform];
const goarch = process.env.GOARCH || archMap[process.env.npm_config_arch || process.arch];
if (!goos || !goarch) {
  console.error(`Unsupported target ${process.platform}/${process.arch}`);
  process.exit(1);
}

const binary = join(outDir, goos === 'windows' ? 'securevault-server.exe' : 'securevault-server');
mkdirSync(outDir, { recursive: true });

console.log(`Building backend for ${goos}/${goarch} -> ${binary}`);
execFileSync(
  'go',
  ['build', '-trimpath', '-ldflags=-s -w', '-o', binary, './cmd/server'],
  {
    cwd: backendDir,
    stdio: 'inherit',
    // modernc.org/sqlite is pure Go, so CGO stays off and cross-compiling works.
    env: { ...process.env, GOOS: goos, GOARCH: goarch, CGO_ENABLED: '0' },
  },
);
