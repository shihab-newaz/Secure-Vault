import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { isAppUrl } from '../src/main/appUrl';
import { channelFor, registerIpc, type IpcDeps } from '../src/main/ipc';
import { VAULT_METHODS } from '../src/shared/api';
import { github, newVault, PASSWORD, tempDir } from './helpers';

type Listener = (event: { senderFrame: { url: string } | null }, ...args: unknown[]) => unknown;

function setup(overrides: Partial<IpcDeps> = {}) {
  const listeners = new Map<string, Listener>();
  const deps: IpcDeps = {
    vault: newVault(),
    chooseSavePath: vi.fn(async () => null),
    chooseOpenPath: vi.fn(async () => null),
    readTextFile: vi.fn(async () => ''),
    writeTextFile: vi.fn(async () => undefined),
    copySecret: vi.fn(async () => undefined),
    onLocked: vi.fn(),
    ...overrides,
  };
  registerIpc({ handle: (channel, listener) => listeners.set(channel, listener) }, deps, isAppUrl);
  const call = (method: string, url: string | null, ...args: unknown[]) =>
    Promise.resolve(listeners.get(channelFor(method as never))!({ senderFrame: url === null ? null : { url } }, ...args));
  const fromApp = (method: string, ...args: unknown[]) => call(method, 'app://securevault/', ...args);
  return { deps, listeners, call, fromApp };
}

describe('IPC bridge', () => {
  it('registers exactly one channel per vault method', () => {
    const { listeners } = setup();
    expect([...listeners.keys()].sort()).toEqual(VAULT_METHODS.map((m) => `vault:${m}`).sort());
  });

  it('exposes the same methods in the preload script', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'preload', 'preload.ts'), 'utf8');
    const block = source.slice(source.indexOf('const METHODS'), source.indexOf('];', source.indexOf('const METHODS')));
    const listed = [...block.matchAll(/'([A-Za-z]+)'/g)].map((m) => m[1]);
    expect(listed).toEqual([...VAULT_METHODS]);
  });

  it('refuses calls from anything but the app page', async () => {
    const { call } = setup();
    for (const url of ['https://evil.test/', 'file:///C:/x.html', 'app://other/', 'devtools://devtools/', '']) {
      await expect(call('getState', url)).resolves.toEqual({ ok: false, error: { code: 'INTERNAL', message: 'Request refused.' } });
    }
    await expect(call('getState', null)).resolves.toMatchObject({ ok: false });
  });

  it('returns results and vault errors as values', async () => {
    const { fromApp } = setup();
    await expect(fromApp('getState')).resolves.toEqual({ ok: true, value: 'uninitialized' });
    await expect(fromApp('create', 'short')).resolves.toMatchObject({ ok: false, error: { code: 'WEAK_PASSWORD' } });
    await expect(fromApp('create', PASSWORD)).resolves.toMatchObject({ ok: true });
    await expect(fromApp('getState')).resolves.toEqual({ ok: true, value: 'unlocked' });
  });

  it('rejects arguments of the wrong shape', async () => {
    const { fromApp } = setup();
    await fromApp('create', PASSWORD);
    for (const [method, args] of [
      ['unlock', [42]],
      ['unlock', ['x'.repeat(5000)]],
      ['createCredential', ['GitHub']],
      ['createCredential', [{ type: 'website', name: 'x', fields: { password: 7 } }]],
      ['revealField', [{}, 'password']],
      ['saveRecoveryCodes', ['not a list']],
    ] as const) {
      await expect(fromApp(method, ...args)).resolves.toMatchObject({ ok: false, error: { code: 'INVALID_INPUT' } });
    }
  });

  it('copies in the main process and never returns the secret', async () => {
    const { deps, fromApp } = setup();
    await fromApp('create', PASSWORD);
    const created = (await fromApp('createCredential', github)) as { value: { id: string } };
    const result = await fromApp('copyField', created.value.id, 'password');
    expect(result).toEqual({ ok: true, value: undefined });
    expect(deps.copySecret).toHaveBeenCalledWith('hunter2-very-secret');
  });

  it('hides unexpected errors behind a generic message', async () => {
    const vault = newVault();
    const { fromApp } = setup({ vault });
    await fromApp('create', PASSWORD);
    vi.spyOn(vault, 'listCredentials').mockImplementation(() => {
      throw new Error('disk on fire at C:\\Users\\someone');
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(fromApp('listCredentials')).resolves.toEqual({
      ok: false,
      error: { code: 'INTERNAL', message: 'Something went wrong. Try again.' },
    });
  });

  it('backs up to the chosen file, and does nothing when the dialog is cancelled', async () => {
    const target = path.join(tempDir(), 'b.securevault');
    const chooseSavePath = vi.fn<IpcDeps['chooseSavePath']>(async () => null);
    const { fromApp } = setup({ chooseSavePath });
    await fromApp('create', PASSWORD);
    await expect(fromApp('backup', PASSWORD)).resolves.toEqual({ ok: true, value: null });
    chooseSavePath.mockResolvedValueOnce(target);
    await expect(fromApp('backup', PASSWORD)).resolves.toEqual({ ok: true, value: target });
    expect(fs.existsSync(target)).toBe(true);
  });

  it('tells the window when the vault is locked', async () => {
    const { deps, fromApp } = setup();
    await fromApp('create', PASSWORD);
    await fromApp('lock');
    expect(deps.onLocked).toHaveBeenCalled();
    await expect(fromApp('getState')).resolves.toEqual({ ok: true, value: 'locked' });
  });
});
