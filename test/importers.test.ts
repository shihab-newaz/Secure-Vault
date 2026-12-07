import { describe, expect, it } from 'vitest';

import { parseCsv } from '../src/main/vault/csv';
import { parseImport } from '../src/main/vault/importers';

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, commas, newlines and a BOM', () => {
    const text = '﻿a,b,c\r\n"x, y","say ""hi""","line1\nline2"\n\n1,,3';
    expect(parseCsv(text)).toEqual([
      ['a', 'b', 'c'],
      ['x, y', 'say "hi"', 'line1\nline2'],
      ['1', '', '3'],
    ]);
  });
});

describe('parseImport', () => {
  it('reads Chrome and Edge exports', () => {
    const result = parseImport('name,url,username,password,note\nGitHub,https://github.com/,octo,pw,hello\n');
    expect(result).toEqual({
      format: 'Chrome or Edge',
      skipped: 0,
      credentials: [
        { type: 'website', name: 'GitHub', fields: { url: 'https://github.com/', username: 'octo', password: 'pw', notes: 'hello' } },
      ],
    });
  });

  it('reads Firefox exports and names entries by host', () => {
    const csv =
      '"url","username","password","httpRealm","formActionOrigin","guid","timeCreated","timeLastUsed","timePasswordChanged"\n' +
      '"https://www.example.com","me","pw",,"https://www.example.com","{x}","1","2","3"\n';
    expect(parseImport(csv)?.credentials[0]).toMatchObject({ name: 'example.com', fields: { username: 'me', password: 'pw' } });
    expect(parseImport(csv)?.format).toBe('Firefox');
  });

  it('reads Bitwarden exports and skips items that are not logins', () => {
    const csv =
      'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n' +
      'Work,1,login,AWS,root acct,,0,"https://aws.amazon.com,https://console.aws.amazon.com",admin,pw,\n' +
      ',,note,Wifi,the code is 1234,,0,,,,\n';
    const result = parseImport(csv)!;
    expect(result.format).toBe('Bitwarden');
    expect(result.skipped).toBe(1);
    expect(result.credentials[0]).toMatchObject({
      name: 'AWS',
      fields: { url: 'https://aws.amazon.com', username: 'admin', password: 'pw', notes: 'root acct' },
    });
  });

  it('reads KeePassXC exports and keeps non-web URLs in the notes', () => {
    const csv =
      '"Group","Title","Username","Password","URL","Notes","TOTP","Icon","Last Modified","Created"\n' +
      '"Root","Server","root","pw","ssh://10.0.0.1","","","0","",""\n';
    const result = parseImport(csv)!;
    expect(result.format).toBe('KeePassXC');
    expect(result.credentials[0].fields).toEqual({ url: '', username: 'root', password: 'pw', notes: 'Original URL: ssh://10.0.0.1' });
  });

  it('skips rows without a password and returns null for unknown files', () => {
    expect(parseImport('name,url,username,password\nA,https://a.test,u,\n')?.skipped).toBe(1);
    expect(parseImport('col1,col2\n1,2\n')).toBeNull();
    expect(parseImport('')).toBeNull();
  });
});
