import { useCallback, useEffect, useState } from 'react';

import {
  DEFAULT_PASSPHRASE,
  DEFAULT_PASSWORD,
  generatePassphrase,
  generatePassword,
  passphraseBits,
  passwordBits,
  type PassphraseOptions,
  type PasswordOptions,
} from '../lib/generator';

type Mode = 'password' | 'passphrase';

/** Generates a value for a Secret Field. Nothing is stored until the owner saves the form. */
export function Generator({ onUse, onClose }: { onUse: (value: string) => void; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>('password');
  const [pw, setPw] = useState<PasswordOptions>(DEFAULT_PASSWORD);
  const [phrase, setPhrase] = useState<PassphraseOptions>(DEFAULT_PASSPHRASE);
  const [value, setValue] = useState('');

  const regenerate = useCallback(() => {
    try {
      setValue(mode === 'password' ? generatePassword(pw) : generatePassphrase(phrase));
    } catch {
      setValue('');
    }
  }, [mode, pw, phrase]);
  useEffect(regenerate, [regenerate]);

  const bits = mode === 'password' ? passwordBits(pw) : passphraseBits(phrase);
  const noSets = mode === 'password' && !pw.lowercase && !pw.uppercase && !pw.digits && !pw.symbols;

  return (
    <div className="generator" role="group" aria-label="Password generator">
      <div className="segmented" role="radiogroup" aria-label="Kind">
        {(['password', 'passphrase'] as const).map((m) => (
          <label key={m} className={mode === m ? 'segment segment-on' : 'segment'}>
            <input type="radio" name="generator-mode" checked={mode === m} onChange={() => setMode(m)} />
            {m === 'password' ? 'Random characters' : 'Words'}
          </label>
        ))}
      </div>

      <output className="mono generated" aria-live="polite">
        {noSets ? 'Choose at least one kind of character.' : value}
      </output>
      <p className="hint">{noSets ? '' : `About ${bits} bits of randomness.`}</p>

      {mode === 'password' ? (
        <div className="generator-options">
          <label className="field field-inline">
            <span>Length</span>
            <input type="range" min={8} max={64} value={pw.length} onChange={(e) => setPw({ ...pw, length: Number(e.target.value) })} />
            <span className="range-value">{pw.length}</span>
          </label>
          {(
            [
              ['lowercase', 'a–z'],
              ['uppercase', 'A–Z'],
              ['digits', '2–9'],
              ['symbols', '!#$%'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="check">
              <input type="checkbox" checked={pw[key]} onChange={(e) => setPw({ ...pw, [key]: e.target.checked })} />
              <span>{label}</span>
            </label>
          ))}
        </div>
      ) : (
        <div className="generator-options">
          <label className="field field-inline">
            <span>Words</span>
            <input type="range" min={4} max={10} value={phrase.words} onChange={(e) => setPhrase({ ...phrase, words: Number(e.target.value) })} />
            <span className="range-value">{phrase.words}</span>
          </label>
          <label className="field field-inline">
            <span>Between words</span>
            <select value={phrase.separator} onChange={(e) => setPhrase({ ...phrase, separator: e.target.value })}>
              <option value="-">Hyphen</option>
              <option value=" ">Space</option>
              <option value=".">Dot</option>
              <option value="_">Underscore</option>
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={phrase.capitalize} onChange={(e) => setPhrase({ ...phrase, capitalize: e.target.checked })} />
            <span>Capitalize</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={phrase.includeNumber} onChange={(e) => setPhrase({ ...phrase, includeNumber: e.target.checked })} />
            <span>Add a number</span>
          </label>
        </div>
      )}

      <div className="actions">
        <button type="button" className="button" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="button" onClick={regenerate} disabled={noSets}>
          Generate another
        </button>
        <button type="button" className="button button-primary" onClick={() => onUse(value)} disabled={noSets || !value}>
          Use this
        </button>
      </div>
    </div>
  );
}
